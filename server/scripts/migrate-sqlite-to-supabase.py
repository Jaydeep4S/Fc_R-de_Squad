import json
import os
import sqlite3
import sys
import urllib.error
import urllib.request
from pathlib import Path


TABLES = ["riders", "rides", "locations", "alerts", "counters", "audit_logs", "messages"]
BATCH_SIZE = 10


def convert_row(table, row):
    values = dict(row)
    if table == "rides":
        values["flagged"] = bool(values["flagged"])
    elif table == "messages":
        values["recipientIds"] = json.loads(values["recipientIds"])
    return values


def upload_rows(base_url, key, table, rows):
    endpoint = f"{base_url.rstrip('/')}/rest/v1/{table}"
    for offset in range(0, len(rows), BATCH_SIZE):
        body = json.dumps(rows[offset : offset + BATCH_SIZE]).encode("utf-8")
        request = urllib.request.Request(
            f"{endpoint}?on_conflict={('name' if table == 'counters' else 'id')}",
            data=body,
            method="POST",
            headers={
                "apikey": key,
                "Authorization": f"Bearer {key}",
                "Content-Type": "application/json",
                "Prefer": "resolution=merge-duplicates,return=minimal",
            },
        )
        try:
            with urllib.request.urlopen(request, timeout=30) as response:
                if response.status >= 300:
                    raise RuntimeError(f"Supabase returned HTTP {response.status} for {table}.")
        except urllib.error.HTTPError as error:
            message = error.read().decode("utf-8", errors="replace")
            raise RuntimeError(f"Supabase rejected {table}: HTTP {error.code}: {message}") from error
        print(f"Uploaded {table}: {min(offset + BATCH_SIZE, len(rows))}/{len(rows)}")


def main():
    base_url = os.environ.get("SUPABASE_URL")
    key = os.environ.get("SUPABASE_SECRET_KEY") or os.environ.get("SUPABASE_SERVICE_ROLE_KEY")
    if not base_url or not key:
        raise RuntimeError("Set SUPABASE_URL and SUPABASE_SECRET_KEY before running this script.")

    default_db = Path(__file__).resolve().parents[1] / "data" / "fc_ride_squad.sqlite"
    db_path = Path(sys.argv[1]) if len(sys.argv) > 1 else default_db
    if not db_path.is_file():
        raise RuntimeError(f"SQLite database not found: {db_path}")

    with sqlite3.connect(db_path) as connection:
        connection.row_factory = sqlite3.Row
        for table in TABLES:
            rows = [
                convert_row(table, row)
                for row in connection.execute(f'SELECT * FROM "{table}"')
            ]
            upload_rows(base_url, key, table, rows)

    print("SQLite data migration complete.")


if __name__ == "__main__":
    main()
