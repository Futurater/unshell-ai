"""Screen a resolved owner against the local SDN snapshot."""
from contextlib import closing
from pathlib import Path
import sqlite3

DATABASE = Path(__file__).resolve().parents[1] / "data" / "sanctions.db"


def query_ofac(name: str) -> tuple[str, str]:
    name = (name or "").strip().removesuffix(" (PDF Verified)")
    if not name or name.lower().startswith(("unknown", "unresolved")):
        return "pending", "No resolved owner to screen"
    try:
        with closing(sqlite3.connect(DATABASE.as_uri() + "?mode=ro", uri=True)) as db:
            if not db.execute("SELECT 1 FROM sdn_list WHERE trim(name) <> '' LIMIT 1").fetchone():
                return "unavailable", "Empty OFAC database"
            # A name alone cannot establish identity. Even an exact hit needs review.
            words = [w for w in name.replace(",", " ").split() if len(w) >= 4]
            for term in dict.fromkeys([name, *words]):
                row = db.execute(
                    "SELECT name FROM sdn_list WHERE instr(upper(name), upper(?)) > 0 LIMIT 1",
                    (term,),
                ).fetchone()
                if row:
                    return "potential_match", f"Review OFAC candidate {row[0]} (matched {term})"
    except sqlite3.Error:
        return "unavailable", "OFAC database unavailable"
    return "clear", "No name match in local OFAC data"
