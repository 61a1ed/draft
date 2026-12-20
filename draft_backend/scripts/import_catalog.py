"""Import a Pokémon CSV, local PNG images, and optional Showdown details into a database."""

from __future__ import annotations

import argparse
import csv
import hashlib
import json
import os
import sys
from dataclasses import dataclass
from pathlib import Path, PureWindowsPath

import psycopg
from psycopg.types.json import Jsonb

COLUMNS = ("dex", "species", "form", "points", "image_path")
STATS = ("hp", "attack", "defense", "special_attack", "special_defense", "speed")
SP_KEYS = ("hp", "atk", "def", "spa", "spd", "spe")
NATURES = frozenset((
    "Adamant", "Bashful", "Bold", "Brave", "Calm", "Careful", "Docile", "Gentle", "Hardy",
    "Hasty", "Impish", "Jolly", "Lax", "Lonely", "Mild", "Modest", "Naive", "Naughty",
    "Quiet", "Quirky", "Rash", "Relaxed", "Sassy", "Serious", "Timid",
))
# The deployment initializer takes this same database-scoped transaction lock.
CATALOG_LOCK = 0x444C434154414C4F


def lock_catalog(conn: psycopg.Connection) -> None:
    """Serialize catalog/schema work without tying ownership to a host machine."""
    row = conn.execute("SELECT pg_try_advisory_xact_lock(%s)", (CATALOG_LOCK,)).fetchone()
    if not row or not row[0]:
        raise RuntimeError("Another database initialization or catalog import is running")


@dataclass(frozen=True)
class Details:
    types: tuple[str, ...]
    abilities: tuple[str, ...]
    hidden_ability: str | None
    stats: tuple[int, ...]  # In STATS order.

    @property
    def values(self) -> tuple:
        return (list(self.types), list(self.abilities), self.hidden_ability, *self.stats)


@dataclass(frozen=True)
class Move:
    name: str
    type: str
    category: str
    power: int | None
    accuracy: int | None
    pp: int | None
    description: str | None


@dataclass(frozen=True)
class Mega:
    name: str
    details: Details
    image_hash: str | None


@dataclass(frozen=True)
class BattleForm:
    name: str  # Showdown forme name, e.g. "Palafin-Hero".
    forme: str  # e.g. "Hero".
    details: Details
    image_hash: str | None


@dataclass(frozen=True)
class Pokemon:
    dex: int
    species: str
    form: str
    points: int
    image_hash: str
    details: Details | None = None
    megas: tuple[Mega, ...] = ()
    moves: tuple[Move, ...] = ()
    default_set: dict | None = None
    battle_forms: tuple[BattleForm, ...] = ()
    base_forme: str | None = None

    @property
    def name(self) -> str:
        return f"{self.species} ({self.form})" if self.form else self.species


def read_png(root: Path, relative: str, images: dict[str, bytes]) -> str:
    """Add a PNG beneath root to images and return its SHA-256 hash."""
    relative = relative.strip()
    if not relative or ":" in relative or PureWindowsPath(relative).anchor:
        raise ValueError("Image path must be relative; URLs are not supported")
    path = (root / relative).resolve(strict=True)
    if not path.is_relative_to(root) or not path.is_file():
        raise ValueError("Image must be a file beneath the image root")
    data = path.read_bytes()
    # Accept the PNG format used by this catalog; no conversion or network fetch.
    if (not data.startswith(b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR")
            or not data.endswith(b"\x00\x00\x00\x00IEND\xaeB`\x82")):
        raise ValueError("Image must have a PNG header and end marker")
    digest = hashlib.sha256(data).hexdigest()
    images[digest] = data
    return digest


def names(value, label: str, limit: int) -> tuple[str, ...]:
    if (not isinstance(value, list) or not 1 <= len(value) <= limit
            or not all(isinstance(v, str) and v.strip() for v in value)):
        raise ValueError(f"{label} must be a list of 1 to {limit} names")
    return tuple(v.strip() for v in value)


def parse_details(entry: dict) -> Details:
    hidden, stats = entry.get("hidden_ability"), entry.get("base_stats")
    if hidden is not None and not (isinstance(hidden, str) and hidden.strip()):
        raise ValueError("Hidden ability must be a name or null")
    if not isinstance(stats, dict) or not all(
        type(stats.get(stat)) is int and 1 <= stats[stat] <= 255 for stat in STATS
    ):
        raise ValueError("Base stats must include " + ", ".join(STATS) + " from 1 to 255")
    return Details(
        names(entry.get("types"), "Types", 2),
        names(entry.get("abilities"), "Abilities", 3),
        hidden and hidden.strip(),
        tuple(stats[stat] for stat in STATS),
    )


def parse_move(entry: dict) -> Move:
    if not isinstance(entry, dict):
        raise ValueError("Move entry must be an object")
    name = names([entry.get("name")], "Move name", 1)[0]
    move_type = names([entry.get("type")], "Move type", 1)[0]
    category = entry.get("category")
    if category not in {"Physical", "Special", "Status"}:
        raise ValueError("Move category must be Physical, Special, or Status")
    power, accuracy, pp = entry.get("power"), entry.get("accuracy"), entry.get("pp")
    if power is not None and not (type(power) is int and power > 0):
        raise ValueError("Move power must be a positive integer or null")
    if accuracy is not None and not (type(accuracy) is int and 1 <= accuracy <= 100):
        raise ValueError("Move accuracy must be 1..100 or null")
    if pp is not None and not (type(pp) is int and pp > 0):
        raise ValueError("Move PP must be a positive integer or null")
    desc = entry.get("description")
    if desc is not None and not (isinstance(desc, str) and desc.strip()):
        raise ValueError("Move description must be a string or null")
    return Move(name, move_type, category, power, accuracy, pp, desc and desc.strip())


def parse_default_set(entry, learned: set[str], megas: set[str]) -> dict | None:
    """Validate a snapshot default set; moves must come from the Pokémon's learnset."""
    if entry is None:
        return None
    if not isinstance(entry, dict):
        raise ValueError("Default set must be an object or null")
    species = names([entry.get("species")], "Default set species", 1)[0]
    mega = entry.get("mega")
    if mega is not None and mega not in megas:
        raise ValueError(f"Default set Mega is not one of this Pokémon's Megas: {mega!r}")
    optional = {}
    for key in ("ability", "item"):
        value = entry.get(key)
        if value is not None and not (isinstance(value, str) and value.strip()):
            raise ValueError(f"Default set {key} must be a name or null")
        optional[key] = value and value.strip()
    nature, sps = entry.get("nature"), entry.get("sps")
    if nature is not None and nature not in NATURES:
        raise ValueError(f"Default set nature is invalid: {nature!r}")
    if sps is not None and not (
        isinstance(sps, dict) and sorted(sps) == sorted(SP_KEYS)
        and all(type(v) is int and 0 <= v <= 32 for v in sps.values())
        and sum(sps.values()) <= 66
    ):
        raise ValueError("Default set stat points must be 0..32 each and at most 66 in total")
    if (nature is None) != (sps is None):
        raise ValueError("Default set nature and stat points must both be present or absent")
    moves = entry.get("moves")
    if (not isinstance(moves, list) or len(moves) > 4
            or not all(isinstance(m, str) for m in moves) or len(set(moves)) != len(moves)):
        raise ValueError("Default set moves must be a list of up to 4 different moves")
    unknown = [m for m in moves if m not in learned]
    if unknown:
        raise ValueError(f"Default set move is not in the learnset: {unknown[0]!r}")
    return {
        "species": species, "mega": mega, **optional, "nature": nature,
        "sps": sps and {k: sps[k] for k in SP_KEYS}, "moves": list(moves),
    }


def load_details(path: Path) -> tuple[dict[tuple[int, str], dict], dict[str, Move]]:
    """Index a snapshot_showdown.py file by the CSV's dex/form key and move name."""
    data = json.loads(path.read_text(encoding="utf-8"))
    entries = data.get("pokemon") if isinstance(data, dict) else None
    if not isinstance(entries, list) or not all(isinstance(e, dict) for e in entries):
        raise ValueError("Details file must contain a list of Pokémon")
    raw_moves = data.get("moves", [])
    if not isinstance(raw_moves, list):
        raise ValueError("Details moves must be a list")
    moves: dict[str, Move] = {}
    for raw in raw_moves:
        move = parse_move(raw)
        if move.name in moves:
            raise ValueError(f"Duplicate move definition: {move.name}")
        moves[move.name] = move
    return {(e.get("dex"), str(e.get("form", "")).strip()): e for e in entries}, moves


def load_catalog(
    csv_path: Path, image_root: Path, details_path: Path | None = None
) -> tuple[list[Pokemon], dict[str, bytes]]:
    """Read and validate everything before opening a database connection."""
    root = image_root.resolve(strict=True)
    if not root.is_dir():
        raise ValueError("Image root must be a directory")
    known, move_defs = load_details(details_path) if details_path else (None, {})
    pokemon, images, seen = [], {}, set()
    with csv_path.open(encoding="utf-8-sig", newline="") as stream:
        reader = csv.DictReader(stream, strict=True)
        if reader.fieldnames is None or sorted(reader.fieldnames) != sorted(COLUMNS):
            raise ValueError("CSV columns must be: " + ", ".join(COLUMNS))
        for row in reader:
            try:
                if None in row or any(value is None for value in row.values()):
                    raise ValueError("Incorrect number of columns")
                if any("\x00" in value for value in row.values()):
                    raise ValueError("NUL characters are not allowed")
                dex, points = int(row["dex"]), int(row["points"])
                if not 1 <= dex <= 2147483647 or not 0 <= points <= 2147483647:
                    raise ValueError("Dex must be positive and points nonnegative, within int32")
                species, form = row["species"].strip(), row["form"].strip()
                if not species:
                    raise ValueError("Species is required")
                key = (dex, form)
                if key in seen:
                    raise ValueError(f"Duplicate dex/form: {key}")
                seen.add(key)
                digest = read_png(root, row["image_path"], images)
                details, megas, moves, default_set = None, (), (), None
                battle_forms, base_forme = (), None
                if known is not None:
                    entry = known.get(key)
                    if entry is None:
                        raise ValueError(f"No Showdown details for dex/form {key}")
                    details = parse_details(entry)
                    raw_megas = entry.get("megas", [])
                    if not isinstance(raw_megas, list) or not all(
                        isinstance(m, dict) for m in raw_megas
                    ):
                        raise ValueError("Megas must be a list")
                    megas = tuple(
                        Mega(
                            names([m.get("name")], "Mega name", 1)[0],
                            parse_details(m),
                            read_png(root, m["image_path"], images) if m.get("image_path")
                            else None,
                        )
                        for m in raw_megas
                    )
                    if len({m.name for m in megas}) != len(megas):
                        raise ValueError("Duplicate Mega name")
                    raw_forms = entry.get("battle_forms", [])
                    if not isinstance(raw_forms, list) or not all(
                        isinstance(f, dict) for f in raw_forms
                    ):
                        raise ValueError("Battle forms must be a list")
                    battle_forms = tuple(
                        BattleForm(
                            names([f.get("name")], "Battle form name", 1)[0],
                            names([f.get("forme")], "Battle form forme", 1)[0],
                            parse_details(f),
                            read_png(root, f["image_path"], images) if f.get("image_path")
                            else None,
                        )
                        for f in raw_forms
                    )
                    if len({f.name for f in battle_forms}) != len(battle_forms):
                        raise ValueError("Duplicate battle form name")
                    raw_base_forme = entry.get("base_forme")
                    if raw_base_forme is not None:
                        base_forme = names([raw_base_forme], "Base forme", 1)[0]
                    raw_pokemon_moves = entry.get("moves", [])
                    if not isinstance(raw_pokemon_moves, list) or not all(
                        isinstance(m, str) and m.strip() for m in raw_pokemon_moves
                    ):
                        raise ValueError("Moves must be a list of move names")
                    move_names = [m.strip() for m in raw_pokemon_moves]
                    if len(set(move_names)) != len(move_names):
                        raise ValueError("Duplicate move name")
                    unknown = [m for m in move_names if m not in move_defs]
                    if unknown:
                        raise ValueError(f"Unknown move: {unknown[0]}")
                    moves = tuple(move_defs[m] for m in move_names)
                    default_set = parse_default_set(
                        entry.get("default_set"), set(move_names), {m.name for m in megas}
                    )
                pokemon.append(
                    Pokemon(
                        dex, species, form, points, digest, details, megas, moves, default_set,
                        battle_forms, base_forme,
                    )
                )
            except (OSError, ValueError) as exc:
                raise ValueError(f"CSV line {reader.line_num}: {exc}") from exc
    if not pokemon:
        raise ValueError("CSV contains no Pokémon")
    return pokemon, images


def import_catalog(conninfo: str, pokemon: list[Pokemon], images: dict[str, bytes]) -> None:
    """Atomically upsert by dex/form; preserve IDs, picks, and omitted catalog rows."""
    with psycopg.connect(conninfo) as conn:
        import_catalog_connection(conn, pokemon, images)


def import_catalog_connection(
    conn: psycopg.Connection, pokemon: list[Pokemon], images: dict[str, bytes]
) -> None:
    """Import on a caller-owned connection so deployment checks share its lock."""
    with conn.transaction():
        lock_catalog(conn)
        conn.execute("SET LOCAL ROLE dl_owner")
        with conn.cursor() as cursor:
            cursor.executemany(
                "INSERT INTO dl.asset (hash, content_type, data) VALUES (%s, 'image/png', %s) "
                "ON CONFLICT (hash) DO NOTHING",
                list(images.items()),
            )
            cursor.executemany(
                "INSERT INTO dl.draftable (dex, species, form, name, point_cost, image_hash) "
                "VALUES (%s, %s, %s, %s, %s, %s) "
                "ON CONFLICT (dex, form) DO UPDATE SET species = EXCLUDED.species, "
                "name = EXCLUDED.name, point_cost = EXCLUDED.point_cost, "
                "image_hash = EXCLUDED.image_hash",
                [(p.dex, p.species, p.form, p.name, p.points, p.image_hash) for p in pokemon],
            )
            # Rows imported without details keep any details stored earlier.
            detailed = [p for p in pokemon if p.details]
            detail_columns = ", ".join(("types", "abilities", "hidden_ability", *STATS))
            placeholders = ", ".join(["%s"] * (3 + len(STATS)))
            cursor.executemany(
                f"UPDATE dl.draftable SET ({detail_columns}, default_set, base_forme) = "
                f"ROW({placeholders}, %s, %s) WHERE dex = %s AND form = %s",
                [
                    (
                        *p.details.values,
                        None if p.default_set is None else Jsonb(p.default_set),
                        p.base_forme,
                        p.dex,
                        p.form,
                    )
                    for p in detailed
                ],
            )
            cursor.executemany(
                "DELETE FROM dl.battle_form f USING dl.draftable d "
                "WHERE f.draftable_id = d.id AND d.dex = %s AND d.form = %s",
                [(p.dex, p.form) for p in detailed],
            )
            cursor.executemany(
                f"INSERT INTO dl.battle_form (draftable_id, name, forme, {detail_columns}, "
                f"image_hash) SELECT id, %s, %s, {placeholders}, %s FROM dl.draftable "
                "WHERE dex = %s AND form = %s",
                [
                    (f.name, f.forme, *f.details.values, f.image_hash, p.dex, p.form)
                    for p in detailed for f in p.battle_forms
                ],
            )
            cursor.executemany(
                "DELETE FROM dl.mega_evolution m USING dl.draftable d "
                "WHERE m.draftable_id = d.id AND d.dex = %s AND d.form = %s",
                [(p.dex, p.form) for p in detailed],
            )
            cursor.executemany(
                f"INSERT INTO dl.mega_evolution (draftable_id, name, {detail_columns}, "
                f"image_hash) SELECT id, %s, {placeholders}, %s FROM dl.draftable "
                "WHERE dex = %s AND form = %s",
                [
                    (m.name, *m.details.values, m.image_hash, p.dex, p.form)
                    for p in detailed for m in p.megas
                ],
            )
            unique_moves = {m.name: m for p in detailed for m in p.moves}
            cursor.executemany(
                "INSERT INTO dl.move (name, type, category, power, accuracy, pp, description) "
                "VALUES (%s, %s, %s, %s, %s, %s, %s) "
                "ON CONFLICT (name) DO UPDATE SET type = EXCLUDED.type, "
                "category = EXCLUDED.category, power = EXCLUDED.power, "
                "accuracy = EXCLUDED.accuracy, pp = EXCLUDED.pp, "
                "description = EXCLUDED.description",
                [
                    (m.name, m.type, m.category, m.power, m.accuracy, m.pp, m.description)
                    for m in unique_moves.values()
                ],
            )
            cursor.executemany(
                "DELETE FROM dl.draftable_move dm USING dl.draftable d "
                "WHERE dm.draftable_id = d.id AND d.dex = %s AND d.form = %s",
                [(p.dex, p.form) for p in detailed],
            )
            cursor.executemany(
                "INSERT INTO dl.draftable_move (draftable_id, move_name) "
                "SELECT id, %s FROM dl.draftable WHERE dex = %s AND form = %s",
                [(m.name, p.dex, p.form) for p in detailed for m in p.moves],
            )
        conn.execute("RESET ROLE")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("csv", type=Path)
    parser.add_argument("--image-root", required=True, type=Path)
    parser.add_argument(
        "--details", type=Path, help="Showdown details JSON from scripts/snapshot_showdown.py"
    )
    parser.add_argument("--dry-run", action="store_true", help="Validate without database access")
    args = parser.parse_args()
    conninfo = os.environ.get("ADMIN_DATABASE_URL")
    if not args.dry_run and not conninfo:
        parser.error("Set ADMIN_DATABASE_URL to a connection allowed to SET ROLE dl_owner")
    try:
        pokemon, images = load_catalog(args.csv, args.image_root, args.details)
        if not args.dry_run:
            import_catalog(conninfo, pokemon, images)
    except (OSError, ValueError, RuntimeError, csv.Error, psycopg.Error) as exc:
        detail = (
            f"database operation failed (SQLSTATE {exc.sqlstate or 'connection error'})"
            if isinstance(exc, psycopg.Error) else str(exc)
        )
        print(f"Import failed: {detail}", file=sys.stderr)
        raise SystemExit(1) from None
    action = "Validated" if args.dry_run else "Imported"
    megas = sum(len(p.megas) for p in pokemon)
    moves = len({m.name for p in pokemon for m in p.moves})
    sets = sum(1 for p in pokemon if p.default_set)
    forms = sum(len(p.battle_forms) for p in pokemon)
    print(
        f"{action} {len(pokemon)} Pokémon, {megas} Mega Evolutions, {forms} battle forms, "
        f"{moves} moves, "
        f"{sets} default sets, and {len(images)} unique PNG images "
        f"({sum(map(len, images.values())):,} bytes)."
    )


if __name__ == "__main__":
    main()
