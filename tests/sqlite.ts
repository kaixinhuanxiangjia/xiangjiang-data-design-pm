import * as sqlite from "node:sqlite";
import { vi } from "vitest";

// Track real SQLite handles opened by dynamically imported routes. Windows
// cannot remove a temporary database while the module singleton holds it open.
export function trackSqlite() {
  const opened: sqlite.DatabaseSync[] = [];
  vi.doMock("node:sqlite", () => ({
    ...sqlite,
    DatabaseSync: class extends sqlite.DatabaseSync {
      constructor(...args: ConstructorParameters<typeof sqlite.DatabaseSync>) {
        super(...args);
        opened.push(this);
      }
    },
  }));
  return () => {
    vi.doUnmock("node:sqlite");
    for (const db of opened) if (db.isOpen) db.close();
  };
}
