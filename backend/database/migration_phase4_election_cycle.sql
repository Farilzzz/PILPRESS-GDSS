-- =====================================================================
-- Phase 4 — Migration aman: Election Cycle / New Election System
-- Database: gdss_pemilihan_presiden (MariaDB 10.4+ / MySQL 8.0+)
-- =====================================================================
-- Prinsip:
--   * ADDITIVE ONLY. Tidak ada DROP / RENAME / TRUNCATE / UPDATE / DELETE.
--   * Tidak menyentuh baris maupun turunan decision_sessions id = 1.
--   * Kolom baru NULLABLE -> session lama tetap valid tanpa backfill.
--   * Dapat dijalankan berulang lewat backend/tools/migrate_phase4.php.
--
-- Dijalankan oleh: php backend/tools/migrate_phase4.php
-- =====================================================================

-- Jejak auditable: siapa yang membuat siklus dan dari sesi mana.
ALTER TABLE `decision_sessions`
    ADD COLUMN `created_by` INT NULL AFTER `current_round`,
    ADD COLUMN `previous_session_id` INT NULL AFTER `created_by`;

ALTER TABLE `decision_sessions`
    ADD CONSTRAINT `fk_ds_created_by` FOREIGN KEY (`created_by`)
        REFERENCES `users` (`id`) ON DELETE SET NULL,
    ADD CONSTRAINT `fk_ds_previous_session` FOREIGN KEY (`previous_session_id`)
        REFERENCES `decision_sessions` (`id`) ON DELETE SET NULL;

-- Indeks untuk query histori audit per sesi (fitur histori Phase 4).
ALTER TABLE `audit_logs`
    ADD INDEX `idx_audit_session` (`session_id`);
