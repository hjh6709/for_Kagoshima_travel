package db

import (
	"context"
	"errors"
	"fmt"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

type recordingExecer struct {
	statements []string
	err        error
}

func (r *recordingExecer) Exec(_ context.Context, sql string, _ ...any) (pgconn.CommandTag, error) {
	r.statements = append(r.statements, sql)
	return pgconn.CommandTag{}, r.err
}

func TestRunMigrationsAppliesCurrentSchemaIdempotently(t *testing.T) {
	execer := &recordingExecer{}

	if err := RunMigrations(context.Background(), execer); err != nil {
		t.Fatalf("RunMigrations() error = %v", err)
	}

	joined := strings.Join(execer.statements, "\n")
	for _, column := range []string{
		"google_place_id",
		"chinese_name",
		"chinese_address",
		"subway_exit",
		"taxi_phrase",
	} {
		want := "ADD COLUMN IF NOT EXISTS " + column
		if !strings.Contains(joined, want) {
			t.Errorf("migration SQL does not contain %q", want)
		}
	}
	if !strings.Contains(joined, "CREATE TABLE IF NOT EXISTS external_api_monthly_usage") {
		t.Error("migration SQL does not create external_api_monthly_usage")
	}
	if !strings.Contains(joined, "CREATE TABLE IF NOT EXISTS auth_verification_challenges") {
		t.Error("migration SQL does not create auth_verification_challenges")
	}
	if !strings.Contains(joined, "ALTER TABLE IF EXISTS trips\n    ADD COLUMN IF NOT EXISTS destination_country") {
		t.Error("migration SQL does not add trips.destination_country for existing databases")
	}
	if !strings.Contains(joined, "ALTER TABLE IF EXISTS checklists\n    ADD COLUMN IF NOT EXISTS destination_country") {
		t.Error("migration SQL does not add checklists.destination_country for existing databases")
	}
	if !strings.Contains(joined, "CREATE TABLE IF NOT EXISTS checklists") {
		t.Error("migration SQL does not create checklists for existing databases")
	}
	if !strings.Contains(joined, "ADD COLUMN IF NOT EXISTS scheduled_date") {
		t.Error("migration SQL does not add checklists.scheduled_date for existing databases")
	}
	if !strings.Contains(joined, "ADD COLUMN IF NOT EXISTS token_version") {
		t.Error("migration SQL does not add users.token_version for existing databases")
	}
	if !strings.Contains(joined, "ADD COLUMN IF NOT EXISTS failed_login_attempts") {
		t.Error("migration SQL does not add users.failed_login_attempts for existing databases")
	}
	if !strings.Contains(joined, "ADD COLUMN IF NOT EXISTS locked_until") {
		t.Error("migration SQL does not add users.locked_until for existing databases")
	}
	if !strings.Contains(joined, "CREATE TABLE IF NOT EXISTS flights") {
		t.Error("migration SQL does not create flights for existing databases")
	}
	if !strings.Contains(joined, "RENAME COLUMN parent_memo TO guide_memo") {
		t.Error("migration SQL does not rename schedules.parent_memo for existing databases")
	}
	for _, trigger := range []string{
		"schedules_trip_date_guard",
		"checklists_trip_date_guard",
		"trips_dated_items_guard",
	} {
		if !strings.Contains(joined, trigger) {
			t.Errorf("migration SQL does not create %s", trigger)
		}
	}
}

func TestRunMigrationsReportsFailingMigration(t *testing.T) {
	wantErr := errors.New("database unavailable")
	execer := &recordingExecer{err: wantErr}

	err := RunMigrations(context.Background(), execer)
	if !errors.Is(err, wantErr) {
		t.Fatalf("RunMigrations() error = %v, want wrapped %v", err, wantErr)
	}
	if err == nil || !strings.Contains(err.Error(), "add_shanghai_place_fields.sql") {
		t.Fatalf("RunMigrations() error = %v, want migration filename", err)
	}
}

func TestRunMigrationsUpgradesLegacyPlacesSchema(t *testing.T) {
	databaseURL := os.Getenv("TEST_DATABASE_URL")
	if databaseURL == "" {
		t.Skip("TEST_DATABASE_URL is not set")
	}

	ctx := context.Background()
	pool, err := NewPool(databaseURL)
	if err != nil {
		t.Fatalf("NewPool() error = %v", err)
	}
	defer pool.Close()

	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatalf("Begin() error = %v", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	schemaName := fmt.Sprintf("migration_test_%d", time.Now().UnixNano())
	quotedSchema := pgx.Identifier{schemaName}.Sanitize()
	if _, err := tx.Exec(ctx, "CREATE SCHEMA "+quotedSchema); err != nil {
		t.Fatalf("create test schema: %v", err)
	}
	if _, err := tx.Exec(ctx, "SET LOCAL search_path TO "+quotedSchema); err != nil {
		t.Fatalf("set test search_path: %v", err)
	}
	if _, err := tx.Exec(ctx, "CREATE TABLE places (id UUID PRIMARY KEY)"); err != nil {
		t.Fatalf("create legacy places table: %v", err)
	}
	if _, err := tx.Exec(ctx, "CREATE TABLE trips (id UUID PRIMARY KEY)"); err != nil {
		t.Fatalf("create legacy trips table: %v", err)
	}

	// A second run verifies that API restarts do not fail after the migration was applied once.
	for run := 1; run <= 2; run++ {
		if err := RunMigrations(ctx, tx); err != nil {
			t.Fatalf("RunMigrations() run %d error = %v", run, err)
		}
	}

	for _, column := range []string{
		"google_place_id",
		"chinese_name",
		"chinese_address",
		"subway_exit",
		"taxi_phrase",
	} {
		var count int
		err := tx.QueryRow(ctx, `
			SELECT COUNT(*)
			FROM information_schema.columns
			WHERE table_schema = $1 AND table_name = 'places' AND column_name = $2
		`, schemaName, column).Scan(&count)
		if err != nil {
			t.Fatalf("query column %s: %v", column, err)
		}
		if count != 1 {
			t.Errorf("column %s count = %d, want 1", column, count)
		}
	}

	var checklistTableCount int
	if err := tx.QueryRow(ctx, `
		SELECT COUNT(*)
		FROM information_schema.tables
		WHERE table_schema = $1 AND table_name = 'checklists'
	`, schemaName).Scan(&checklistTableCount); err != nil {
		t.Fatalf("query checklists table: %v", err)
	}
	if checklistTableCount != 1 {
		t.Fatalf("checklists table count = %d, want 1", checklistTableCount)
	}

	var scheduledDateColumnCount int
	if err := tx.QueryRow(ctx, `
		SELECT COUNT(*)
		FROM information_schema.columns
		WHERE table_schema = $1 AND table_name = 'checklists' AND column_name = 'scheduled_date'
	`, schemaName).Scan(&scheduledDateColumnCount); err != nil {
		t.Fatalf("query checklists scheduled_date column: %v", err)
	}
	if scheduledDateColumnCount != 1 {
		t.Fatalf("checklists scheduled_date column count = %d, want 1", scheduledDateColumnCount)
	}
}

func TestTripDateInvariantTriggersRejectInvalidWrites(t *testing.T) {
	databaseURL := os.Getenv("TEST_DATABASE_URL")
	if databaseURL == "" {
		t.Skip("TEST_DATABASE_URL is not set")
	}

	ctx := context.Background()
	pool, err := NewPool(databaseURL)
	if err != nil {
		t.Fatalf("NewPool() error = %v", err)
	}
	defer pool.Close()
	if err := RunMigrations(ctx, pool); err != nil {
		t.Fatalf("RunMigrations() error = %v", err)
	}

	tests := []struct {
		name           string
		wantConstraint string
		write          func(context.Context, pgx.Tx, string) error
	}{
		{
			name:           "schedule outside trip",
			wantConstraint: "schedules_within_trip_dates",
			write: func(ctx context.Context, tx pgx.Tx, tripID string) error {
				_, err := tx.Exec(ctx, `INSERT INTO schedules (trip_id, date, time, type, title) VALUES ($1, '2026-08-07', '09:00', 'visit', '기간 밖 일정')`, tripID)
				return err
			},
		},
		{
			name:           "checklist outside trip",
			wantConstraint: "checklists_within_trip_dates",
			write: func(ctx context.Context, tx pgx.Tx, tripID string) error {
				_, err := tx.Exec(ctx, `INSERT INTO checklists (trip_id, category, title, scheduled_date) VALUES ($1, 'daily', '기간 밖 준비물', '2026-08-07')`, tripID)
				return err
			},
		},
		{
			name:           "trip shrink excludes schedule",
			wantConstraint: "trip_contains_dated_items",
			write: func(ctx context.Context, tx pgx.Tx, tripID string) error {
				if _, err := tx.Exec(ctx, `INSERT INTO schedules (trip_id, date, time, type, title) VALUES ($1, '2026-08-06', '09:00', 'visit', '마지막 날 일정')`, tripID); err != nil {
					return err
				}
				_, err := tx.Exec(ctx, `UPDATE trips SET end_date = '2026-08-05' WHERE id = $1`, tripID)
				return err
			},
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			tx, err := pool.Begin(ctx)
			if err != nil {
				t.Fatalf("Begin() error = %v", err)
			}
			defer func() { _ = tx.Rollback(ctx) }()

			var ownerID string
			if err := tx.QueryRow(ctx,
				`INSERT INTO users (email, password) VALUES ($1, 'hash') RETURNING id::text`,
				fmt.Sprintf("date-trigger-%d@example.com", time.Now().UnixNano()),
			).Scan(&ownerID); err != nil {
				t.Fatalf("insert owner: %v", err)
			}
			var tripID string
			if err := tx.QueryRow(ctx,
				`INSERT INTO trips (owner_id, title, start_date, end_date) VALUES ($1, '상하이 여행', '2026-08-03', '2026-08-06') RETURNING id::text`,
				ownerID,
			).Scan(&tripID); err != nil {
				t.Fatalf("insert trip: %v", err)
			}

			err = tt.write(ctx, tx, tripID)
			var postgresError *pgconn.PgError
			if !errors.As(err, &postgresError) {
				t.Fatalf("write error = %v, want PostgreSQL constraint error", err)
			}
			if postgresError.ConstraintName != tt.wantConstraint {
				t.Fatalf("constraint = %q, want %q", postgresError.ConstraintName, tt.wantConstraint)
			}
		})
	}
}

// schema.sql에서 바뀌었지만 마이그레이션이 없던 부분(flights 테이블, schedules.parent_memo
// → guide_memo 이름 변경)을 예전 DB에서도 맞춰 주는지 확인한다.
func TestRunMigrationsReconcilesLegacyFlightsAndGuideMemo(t *testing.T) {
	databaseURL := os.Getenv("TEST_DATABASE_URL")
	if databaseURL == "" {
		t.Skip("TEST_DATABASE_URL is not set")
	}

	ctx := context.Background()
	pool, err := NewPool(databaseURL)
	if err != nil {
		t.Fatalf("NewPool() error = %v", err)
	}
	defer pool.Close()

	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatalf("Begin() error = %v", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	schemaName := fmt.Sprintf("drift_test_%d", time.Now().UnixNano())
	quotedSchema := pgx.Identifier{schemaName}.Sanitize()
	for _, statement := range []string{
		"CREATE SCHEMA " + quotedSchema,
		"SET LOCAL search_path TO " + quotedSchema,
		"CREATE TABLE trips (id UUID PRIMARY KEY)",
		"CREATE TABLE places (id UUID PRIMARY KEY)",
		`CREATE TABLE schedules (
			id UUID PRIMARY KEY,
			trip_id UUID NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
			parent_memo TEXT
		)`,
		"INSERT INTO trips (id) VALUES ('00000000-0000-0000-0000-000000000001')",
		`INSERT INTO schedules (id, trip_id, parent_memo)
		 VALUES ('00000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000001', '공항 리무진 3번')`,
	} {
		if _, err := tx.Exec(ctx, statement); err != nil {
			t.Fatalf("prepare legacy schema %q: %v", statement, err)
		}
	}

	for run := 1; run <= 2; run++ {
		if err := RunMigrations(ctx, tx); err != nil {
			t.Fatalf("RunMigrations() run %d error = %v", run, err)
		}
	}

	var guideMemo string
	if err := tx.QueryRow(ctx, "SELECT guide_memo FROM schedules").Scan(&guideMemo); err != nil {
		t.Fatalf("select guide_memo: %v", err)
	}
	if guideMemo != "공항 리무진 3번" {
		t.Fatalf("guide_memo = %q, want legacy parent_memo value preserved", guideMemo)
	}

	var parentMemoCount int
	if err := tx.QueryRow(ctx, `
		SELECT COUNT(*) FROM information_schema.columns
		WHERE table_schema = $1 AND table_name = 'schedules' AND column_name = 'parent_memo'
	`, schemaName).Scan(&parentMemoCount); err != nil {
		t.Fatalf("query parent_memo column: %v", err)
	}
	if parentMemoCount != 0 {
		t.Fatalf("parent_memo column still exists after rename")
	}

	if _, err := tx.Exec(ctx, `
		INSERT INTO flights (trip_id, direction, label, departure_airport, arrival_airport, departure_date, departure_time)
		VALUES ('00000000-0000-0000-0000-000000000001', 'departure', '출국', 'ICN', 'KOJ', '2027-01-10', '09:00')
	`); err != nil {
		t.Fatalf("insert into migrated flights table: %v", err)
	}
}

func TestRunMigrationsPreservesMixedGuideMemos(t *testing.T) {
	databaseURL := os.Getenv("TEST_DATABASE_URL")
	if databaseURL == "" {
		t.Skip("TEST_DATABASE_URL is not set")
	}
	ctx := context.Background()
	pool, err := NewPool(databaseURL)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	schema := pgx.Identifier{fmt.Sprintf("mixed_memos_%d", time.Now().UnixNano())}.Sanitize()
	for _, stmt := range []string{
		"CREATE SCHEMA " + schema,
		"SET LOCAL search_path TO " + schema,
		"CREATE TABLE trips (id UUID PRIMARY KEY)",
		"CREATE TABLE places (id UUID PRIMARY KEY)",
		"CREATE TABLE schedules (id TEXT PRIMARY KEY, trip_id UUID, parent_memo TEXT, guide_memo TEXT)",
		`INSERT INTO schedules (id, parent_memo, guide_memo) VALUES
			('null-guide', 'legacy note', NULL), ('empty-guide', 'old note', ''),
			('guide-only', NULL, 'current note'), ('same', 'equal note', 'equal note'),
			('conflict', 'original note', 'edited note'), ('empty', NULL, NULL)`,
	} {
		if _, err := tx.Exec(ctx, stmt); err != nil {
			t.Fatal(err)
		}
	}
	if err := RunMigrations(ctx, tx); err != nil {
		t.Fatal(err)
	}

	var guide string
	if err := tx.QueryRow(ctx, "SELECT COALESCE(guide_memo, '') FROM schedules WHERE id = 'null-guide'").Scan(&guide); err != nil || guide != "legacy note" {
		t.Fatalf("legacy-only guide memo = %q, err = %v", guide, err)
	}
	check := func(id, wantGuide, wantArchived string) {
		t.Helper()
		var guide, archived string
		err := tx.QueryRow(ctx, `SELECT COALESCE(guide_memo, ''), COALESCE(parent_memo_legacy, '') FROM schedules WHERE id = $1`, id).Scan(&guide, &archived)
		if err != nil || guide != wantGuide || archived != wantArchived {
			t.Errorf("%s: guide=%q legacy=%q err=%v, want %q and %q", id, guide, archived, err, wantGuide, wantArchived)
		}
	}
	check("null-guide", "legacy note", "legacy note")
	check("empty-guide", "old note", "old note")
	check("guide-only", "current note", "")
	check("same", "equal note", "equal note")
	check("conflict", "edited note", "original note")
	check("empty", "", "")

	if _, err := tx.Exec(ctx, "UPDATE schedules SET guide_memo = '' WHERE id = 'null-guide'"); err != nil {
		t.Fatal(err)
	}
	if err := RunMigrations(ctx, tx); err != nil {
		t.Fatal(err)
	}
	check("null-guide", "", "legacy note")
	check("conflict", "edited note", "original note")
}
