CREATE DATABASE IF NOT EXISTS ncgtc_local
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

-- Create a dedicated local application user in MySQL Workbench or the MySQL
-- command line, replacing the placeholder with a password you choose:
-- CREATE USER 'ncgtc_app'@'localhost' IDENTIFIED BY 'choose-a-local-password';
-- GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX,
--   CREATE ROUTINE, ALTER ROUTINE, EXECUTE
--   ON ncgtc_local.* TO 'ncgtc_app'@'localhost';
-- FLUSH PRIVILEGES;

-- Back up and restore the configured local database from the project root:
--   pnpm db:backup
--   pnpm db:restore -- backups/mysql/<database>-<timestamp>.sql
-- Restore replaces matching tables. The command asks you to type the configured
-- database name before it imports the SQL file.
