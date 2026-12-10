<?php
declare(strict_types=1);

require_once __DIR__ . '/../src/bootstrap.php';

use Gdss\App;
use Gdss\ApiError;
use Gdss\DecisionService;

$passed = 0;
$failed = 0;

function it(string $testName, callable $fn): void
{
    global $passed, $failed;
    try {
        $fn();
        $passed++;
        echo " [PASS] " . $testName . PHP_EOL;
    } catch (\Throwable $e) {
        $failed++;
        echo " [FAIL] " . $testName . " -> " . $e->getMessage() . " in " . $e->getFile() . ":" . $e->getLine() . PHP_EOL;
    }
}

function assertEquals(mixed $expected, mixed $actual, string $msg = ''): void
{
    if ($expected !== $actual) {
        throw new RuntimeException($msg . ' Expected ' . var_export($expected, true) . ' but got ' . var_export($actual, true));
    }
}

function assertClose(float $expected, float $actual, float $delta = 0.001, string $msg = ''): void
{
    if (abs($expected - $actual) > $delta) {
        throw new RuntimeException($msg . " Expected {$expected} +/- {$delta}, got {$actual}");
    }
}

function assertTrue(bool $condition, string $msg = ''): void
{
    if (!$condition) {
        throw new RuntimeException($msg . ' Expected true but got false');
    }
}

function createTestDb(bool $allowUnknownStatus = false): PDO
{
    $pdo = new PDO('sqlite::memory:', null, null, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false,
    ]);
    $pdo->exec('PRAGMA foreign_keys = ON;');

    // Khusus test anomali: izinkan status di luar lifecycle pada fixture.
    $statusConstraint = $allowUnknownStatus
        ? ''
        : " CHECK(status IN ('assessment', 'voting', 'tie_revote', 'voting_completed', 'ratified'))";

    $pdo->exec("
        CREATE TABLE users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT NOT NULL UNIQUE,
            name TEXT NOT NULL,
            role TEXT NOT NULL CHECK(role IN ('chair', 'member', 'voter')) DEFAULT 'voter',
            password_hash TEXT NOT NULL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE decision_sessions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            title TEXT NOT NULL,
            description TEXT,
            status TEXT NOT NULL{$statusConstraint},
            current_round INTEGER NOT NULL DEFAULT 0,
            created_by INTEGER NULL,
            previous_session_id INTEGER NULL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY(created_by) REFERENCES users(id) ON DELETE SET NULL,
            FOREIGN KEY(previous_session_id) REFERENCES decision_sessions(id) ON DELETE SET NULL
        );
        CREATE TABLE candidates (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            session_id INTEGER NOT NULL DEFAULT 1,
            name TEXT NOT NULL,
            description TEXT,
            vision TEXT,
            mission TEXT,
            work_program TEXT,
            profile TEXT,
            is_finalized INTEGER NOT NULL DEFAULT 1,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME,
            FOREIGN KEY(session_id) REFERENCES decision_sessions(id) ON DELETE CASCADE
        );
        CREATE TABLE criteria (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            session_id INTEGER NOT NULL DEFAULT 1,
            code TEXT NOT NULL,
            name TEXT NOT NULL,
            description TEXT,
            weight INTEGER NOT NULL CHECK(weight > 0),
            type TEXT NOT NULL CHECK(type IN ('benefit', 'cost')),
            is_finalized INTEGER NOT NULL DEFAULT 1,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME,
            UNIQUE(session_id, code),
            FOREIGN KEY(session_id) REFERENCES decision_sessions(id) ON DELETE CASCADE
        );
        CREATE TABLE assessments (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            session_id INTEGER NOT NULL DEFAULT 1,
            user_id INTEGER NOT NULL,
            candidate_id INTEGER NOT NULL,
            criterion_id INTEGER NOT NULL,
            score INTEGER NOT NULL CHECK(score BETWEEN 1 AND 5),
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            UNIQUE(session_id, user_id, candidate_id, criterion_id),
            FOREIGN KEY(session_id) REFERENCES decision_sessions(id) ON DELETE CASCADE,
            FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
            FOREIGN KEY(candidate_id) REFERENCES candidates(id) ON DELETE CASCADE,
            FOREIGN KEY(criterion_id) REFERENCES criteria(id) ON DELETE CASCADE
        );
        CREATE TABLE assessment_status (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            session_id INTEGER NOT NULL DEFAULT 1,
            user_id INTEGER NOT NULL,
            is_finalized INTEGER NOT NULL DEFAULT 0,
            finalized_at DATETIME,
            UNIQUE(session_id, user_id),
            FOREIGN KEY(session_id) REFERENCES decision_sessions(id) ON DELETE CASCADE,
            FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
        );
        CREATE TABLE voting_rounds (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            session_id INTEGER NOT NULL DEFAULT 1,
            round_number INTEGER NOT NULL,
            status TEXT NOT NULL CHECK(status IN ('open', 'completed', 'tie_revote')),
            opened_by INTEGER NOT NULL,
            opened_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            closed_at DATETIME,
            UNIQUE(session_id, round_number),
            FOREIGN KEY(session_id) REFERENCES decision_sessions(id) ON DELETE CASCADE,
            FOREIGN KEY(opened_by) REFERENCES users(id)
        );
        CREATE TABLE votes (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            session_id INTEGER NOT NULL DEFAULT 1,
            round_id INTEGER NOT NULL,
            user_id INTEGER NOT NULL,
            candidate_id INTEGER NOT NULL,
            voted_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            UNIQUE(round_id, user_id),
            FOREIGN KEY(session_id) REFERENCES decision_sessions(id) ON DELETE CASCADE,
            FOREIGN KEY(round_id) REFERENCES voting_rounds(id) ON DELETE CASCADE,
            FOREIGN KEY(user_id) REFERENCES users(id),
            FOREIGN KEY(candidate_id) REFERENCES candidates(id)
        );
        CREATE TABLE final_decisions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            session_id INTEGER NOT NULL DEFAULT 1,
            round_id INTEGER NULL,
            decision_method TEXT NOT NULL DEFAULT 'legacy_vote',
            candidate_id INTEGER NOT NULL,
            approved_by INTEGER NOT NULL,
            reason TEXT NOT NULL,
            total_votes INTEGER NOT NULL,
            percentage REAL NOT NULL,
            approved_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            UNIQUE(session_id),
            FOREIGN KEY(session_id) REFERENCES decision_sessions(id) ON DELETE CASCADE,
            FOREIGN KEY(round_id) REFERENCES voting_rounds(id),
            FOREIGN KEY(candidate_id) REFERENCES candidates(id),
            FOREIGN KEY(approved_by) REFERENCES users(id)
        );
        CREATE TABLE session_voters (
            session_id INTEGER NOT NULL,
            user_id INTEGER NOT NULL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (session_id, user_id),
            FOREIGN KEY(session_id) REFERENCES decision_sessions(id) ON DELETE CASCADE,
            FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
        );
        CREATE TABLE borda_snapshots (
            session_id INTEGER PRIMARY KEY REFERENCES decision_sessions(id),
            calculated_by INTEGER NOT NULL REFERENCES users(id),
            calculated_at TEXT NOT NULL,
            result_json TEXT NOT NULL
        );
        CREATE TABLE login_attempts (
            bucket TEXT PRIMARY KEY,
            attempts INTEGER NOT NULL DEFAULT 1,
            started_at INTEGER NOT NULL
        );
        CREATE TABLE audit_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            session_id INTEGER,
            user_id INTEGER,
            action TEXT NOT NULL,
            details TEXT NOT NULL,
            ip_address TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE SET NULL
        );
    ");

    // Seed Data
    $passHash = password_hash('password123', PASSWORD_BCRYPT);
    $pdo->exec("
        INSERT INTO users (id, username, name, role, password_hash) VALUES
        (1, 'dm1', 'Ketua Panel', 'chair', '{$passHash}'),
        (2, 'dm2', 'Anggota Panel 1', 'member', '{$passHash}'),
        (3, 'dm3', 'Anggota Panel 2', 'member', '{$passHash}');

        INSERT INTO decision_sessions (id, title, description, status, current_round) VALUES
        (1, 'Simulasi GDSS Pemilihan Calon Presiden 2026', 'Deskripsi Sesi', 'assessment', 0);

        INSERT INTO candidates (id, session_id, name, description, vision, mission, work_program, profile, is_finalized) VALUES
        (1, 1, 'Kandidat A', 'Deskripsi A', 'Visi A', 'Misi A', 'Program A', 'Profil A', 1),
        (2, 1, 'Kandidat B', 'Deskripsi B', 'Visi B', 'Misi B', 'Program B', 'Profil B', 1),
        (3, 1, 'Kandidat C', 'Deskripsi C', 'Visi C', 'Misi C', 'Program C', 'Profil C', 1);

        INSERT INTO criteria (id, session_id, code, name, description, weight, type, is_finalized) VALUES
        (1, 1, 'C1', 'Pengalaman kepemimpinan', 'Desc 1', 25, 'benefit', 1),
        (2, 1, 'C2', 'Kejelasan program kerja', 'Desc 2', 30, 'benefit', 1),
        (3, 1, 'C3', 'Rekam jejak kegiatan', 'Desc 3', 25, 'benefit', 1),
        (4, 1, 'C4', 'Kemampuan komunikasi', 'Desc 4', 20, 'benefit', 1);

        -- Nilai matriks Excel
        INSERT INTO assessments (session_id, user_id, candidate_id, criterion_id, score) VALUES
        (1, 1, 1, 1, 5), (1, 1, 1, 2, 5), (1, 1, 1, 3, 4), (1, 1, 1, 4, 4),
        (1, 1, 2, 1, 4), (1, 1, 2, 2, 4), (1, 1, 2, 3, 5), (1, 1, 2, 4, 4),
        (1, 1, 3, 1, 3), (1, 1, 3, 2, 4), (1, 1, 3, 3, 4), (1, 1, 3, 4, 5),

        (1, 2, 1, 1, 4), (1, 2, 1, 2, 5), (1, 2, 1, 3, 4), (1, 2, 1, 4, 4),
        (1, 2, 2, 1, 5), (1, 2, 2, 2, 5), (1, 2, 2, 3, 5), (1, 2, 2, 4, 4),
        (1, 2, 3, 1, 4), (1, 2, 3, 2, 3), (1, 2, 3, 3, 4), (1, 2, 3, 4, 5),

        (1, 3, 1, 1, 5), (1, 3, 1, 2, 5), (1, 3, 1, 3, 4), (1, 3, 1, 4, 5),
        (1, 3, 2, 1, 4), (1, 3, 2, 2, 4), (1, 3, 2, 3, 4), (1, 3, 2, 4, 3),
        (1, 3, 3, 1, 4), (1, 3, 3, 2, 4), (1, 3, 3, 3, 5), (1, 3, 3, 4, 4);

        INSERT INTO assessment_status (session_id, user_id, is_finalized, finalized_at) VALUES
        (1, 1, 0, NULL),
        (1, 2, 0, NULL),
        (1, 3, 0, NULL);
    ");

    return $pdo;
}
