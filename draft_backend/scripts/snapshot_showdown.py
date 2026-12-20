"""Save Showdown types, abilities, base stats, Megas, in-battle forms, Champions moves, and
default sets for the catalog CSV."""

from __future__ import annotations

import argparse
import csv
import json
import re
import sys
from pathlib import Path, PurePosixPath
from urllib.error import HTTPError
from urllib.request import Request, urlopen

SOURCE_URL = "https://play.pokemonshowdown.com/data/pokedex.json"
MOVES_URL = "https://play.pokemonshowdown.com/data/moves.json"
ITEMS_URL = "https://play.pokemonshowdown.com/data/items.js"
TABLES_URL = "https://play.pokemonshowdown.com/data/teambuilder-tables.js"
MOVE_TEXT_URL = (
    "https://raw.githubusercontent.com/smogon/pokemon-showdown/master/data/text/moves.ts"
)
# Smogon publishes monthly Showdown usage statistics per format and rating cutoff.
USAGE_INDEX_URL = "https://www.smogon.com/stats/"
USAGE_URL = "https://www.smogon.com/stats/{month}/chaos/{format}-{cutoff}.json"
USAGE_FORMAT = "gen9championsvgc2026regmc"
USAGE_CUTOFF = 1500
STATS = {"hp": "hp", "atk": "attack", "def": "defense",
         "spa": "special_attack", "spd": "special_defense", "spe": "speed"}
SP_KEYS = tuple(STATS)
# Champions stat points: at most 32 in one stat and 66 in total.
SP_MAX, SP_TOTAL = 32, 66


def to_id(text: str) -> str:
    """Showdown's lookup key: lowercase letters and digits only."""
    return re.sub(r"[^a-z0-9]", "", text.lower())


def is_mega(name: str) -> bool:
    """Charizard-Mega-X and Meowstic-F-Mega are Megas; Meganium is not."""
    return "Mega" in name.split("-")


def fetch_text(url: str) -> str:
    """Fetch a URL using a non-default user agent accepted by Showdown."""
    request = Request(url, headers={"User-Agent": "draft-catalog-snapshot"})
    with urlopen(request, timeout=60) as response:
        return response.read().decode("utf-8")


def parse_champions_table(js_source: str) -> dict:
    """Extract the 'champions' mod table from Showdown's teambuilder-tables.js."""
    match = re.search(r"JSON\.parse\('(.*)'\)", js_source, re.DOTALL)
    if not match:
        raise ValueError("Could not find JSON.parse payload in teambuilder-tables.js")
    raw = re.sub(r"\\(.)", lambda m: "\n" if m.group(1) == "n" else m.group(1), match.group(1))
    tables = json.loads(raw)
    champions = tables.get("champions")
    if not isinstance(champions, dict) or "learnsets" not in champions:
        raise ValueError("Missing champions learnsets in teambuilder-tables.js")
    return champions


def parse_move_descriptions(ts_source: str) -> dict[str, str]:
    """Extract top-level shortDesc (falling back to desc) from Showdown's data/text/moves.ts."""
    descriptions: dict[str, str] = {}
    current_id: str | None = None
    in_nested = False
    for line in ts_source.splitlines():
        key_match = re.match(r'^\t"?([a-z0-9]+)"?: \{$', line)
        if key_match:
            current_id = key_match.group(1)
            in_nested = False
            continue
        if current_id is None:
            continue
        if line == "\t},":
            current_id = None
            continue
        if re.match(r"^\t\t[a-z0-9]+: \{$", line):
            in_nested = True
            continue
        if in_nested:
            if line == "\t\t},":
                in_nested = False
            continue
        short_match = re.match(r'^\t\tshortDesc: "(.*)",$', line)
        if short_match:
            descriptions[current_id] = short_match.group(1).replace('\\"', '"')
        elif current_id not in descriptions:
            desc_match = re.match(r'^\t\tdesc: "(.*)",$', line)
            if desc_match:
                descriptions[current_id] = desc_match.group(1).replace('\\"', '"')
    return descriptions


def learnset_for(
    entry: dict,
    learnsets: dict[str, dict[str, str]],
    moves_index: dict[str, dict],
) -> list[str]:
    """Return sorted Champions move names for a Pokémon entry."""
    species_id = to_id(entry["name"])
    if species_id == "floette" and "floetteeternal" in learnsets:
        species_id = "floetteeternal"
    raw_moves = learnsets.get(species_id)
    if not raw_moves and "baseSpecies" in entry:
        raw_moves = learnsets.get(to_id(entry["baseSpecies"]))
    if not raw_moves:
        raise ValueError(f"No Champions learnset for {entry['name']}")
    return sorted(
        (moves_index[move_id]["name"] for move_id in raw_moves if move_id in moves_index),
        key=str.lower,
    )


def build_moves(
    moves_data: dict[str, dict],
    champions: dict,
    descriptions: dict[str, str] | None = None,
) -> dict[str, dict]:
    """Build Champions-adjusted move dictionary keyed by Showdown move ID."""
    overrides = champions.get("overrideMoveData", {})
    descriptions = descriptions or {}
    result: dict[str, dict] = {}
    for move_id, raw in moves_data.items():
        if not isinstance(raw, dict) or "name" not in raw:
            continue
        merged = {**raw, **overrides.get(move_id, {})}
        power = merged.get("basePower") or None
        acc = merged.get("accuracy")
        accuracy = None if acc is True or not acc else int(acc)
        pp_raw = merged.get("pp")
        if isinstance(pp_raw, int) and pp_raw > 0:
            # Champions caps base PP at 20 and computes max PP as (pp / 5 + 1) * 4
            # unless noPPBoosts is set.
            base_pp = min(pp_raw, 20)
            pp = base_pp if merged.get("noPPBoosts") else int((base_pp // 5 + 1) * 4)
        else:
            pp = None
        result[move_id] = {
            "name": merged["name"],
            "type": merged["type"],
            "category": merged["category"],
            "power": int(power) if isinstance(power, int) and power > 0 else None,
            "accuracy": accuracy,
            "pp": pp,
            "description": descriptions.get(move_id) or merged.get("shortDesc") or None,
        }
    return result


def parse_item_names(js_source: str) -> dict[str, str]:
    """Map Showdown item IDs to display names from items.js (an object literal)."""
    return {
        item_id: name
        for item_id, name in re.findall(r'(?:^|[{,])([a-z0-9]+):\{name:"([^"\\]+)"', js_source)
    }


def usage_months(index_html: str) -> list[str]:
    """Usage-stat months listed on Smogon's index, newest first."""
    months = sorted(set(re.findall(r'href="(\d{4}-\d{2})/"', index_html)), reverse=True)
    if not months:
        raise ValueError("No usage-stat months found on the Smogon stats index")
    return months


def fetch_usage(fmt: str = USAGE_FORMAT, cutoff: int = USAGE_CUTOFF,
                month: str | None = None) -> tuple[str, dict]:
    """Fetch the newest (or the given) month's usage statistics for a format."""
    months = [month] if month else usage_months(fetch_text(USAGE_INDEX_URL))
    for candidate in months:
        url = USAGE_URL.format(month=candidate, format=fmt, cutoff=cutoff)
        try:
            return url, json.loads(fetch_text(url))
        except HTTPError as exc:
            if exc.code != 404:
                raise
    raise ValueError(f"No usage statistics published for {fmt}-{cutoff}")


def ranked(weights: dict[str, float]) -> list[str]:
    """IDs from a usage table, most used first."""
    return [key for key, _ in sorted(weights.items(), key=lambda kv: -kv[1])]


def parse_spread(spread: str) -> tuple[str, dict[str, int]] | None:
    """'Adamant:2/32/0/0/0/32' -> nature and stat points, if legal in Champions."""
    nature, _, values = spread.partition(":")
    parts = values.split("/")
    if not nature or len(parts) != len(SP_KEYS) or not all(p.isdigit() for p in parts):
        return None
    sps = dict(zip(SP_KEYS, map(int, parts)))
    if max(sps.values()) > SP_MAX or sum(sps.values()) > SP_TOTAL:
        return None
    return nature, sps


def default_set_for(
    entry: dict,
    megas: list[dict],
    learnset: list[str],
    usage: dict[str, dict],
    pokedex: dict,
    moves_index: dict[str, dict],
    item_names: dict[str, str],
) -> dict | None:
    """Most common Reg M-C set for the form (base or Mega) players actually use most."""
    candidates = [(entry["name"], None)] + [(m["showdown_name"], m["name"]) for m in megas]
    used = [(usage[name]["Raw count"], name, mega) for name, mega in candidates if name in usage]
    if not used:
        return None
    _, species, mega = max(used, key=lambda u: u[0])
    stats = usage[species]
    form_abilities = {
        to_id(name): name for name in pokedex[to_id(species)]["abilities"].values()
    }
    ability = next(
        (form_abilities[a] for a in ranked(stats.get("Abilities", {})) if a in form_abilities),
        None,
    )
    item = next(
        (item_names[i] for i in ranked(stats.get("Items", {})) if i in item_names), None
    )
    spread = next(
        filter(None, (parse_spread(s) for s in ranked(stats.get("Spreads", {})))), None
    )
    learned = set(learnset)
    moves = [
        moves_index[m]["name"]
        for m in ranked(stats.get("Moves", {}))
        if m in moves_index and moves_index[m]["name"] in learned
    ][:4]
    return {
        "species": species,
        "mega": mega,
        "ability": ability,
        "item": item,
        "nature": spread[0] if spread else None,
        "sps": spread[1] if spread else None,
        "moves": moves,
    }


def battle_data(entry: dict) -> dict:
    abilities = entry["abilities"]
    return {
        "types": entry["types"],
        "abilities": [abilities[slot] for slot in ("0", "1", "S") if slot in abilities],
        "hidden_ability": abilities.get("H"),
        "base_stats": {name: entry["baseStats"][key] for key, name in STATS.items()},
    }


def megas_for(entry: dict, pokedex: dict, image_root: Path, sprite_dir: str) -> list[dict]:
    """Megas of the base species that belong to this form (e.g. Meowstic-F-Mega)."""
    base = pokedex[to_id(entry.get("baseSpecies", entry["name"]))]
    formes = [base["name"], *base.get("otherFormes", [])]
    result = []
    for name in filter(is_mega, formes):
        mega = pokedex[to_id(name)]
        # The longest non-Mega forme name prefixing the Mega's name owns it.
        owner = max((f for f in formes if name.startswith(f + "-") and not is_mega(f)), key=len)
        if owner != entry["name"]:
            continue
        suffix = mega["forme"].split("Mega", 1)[1].strip("-")
        sprite = f"{sprite_dir}/{to_id(mega['baseSpecies'])}-{to_id(mega['forme'])}.png"
        result.append({
            "name": f"Mega {mega['baseSpecies']}" + (f" {suffix}" if suffix else ""),
            "showdown_name": mega["name"],
            **battle_data(mega),
            "image_path": sprite if (image_root / sprite).is_file() else None,
        })
    return result


def battle_forms_for(entry: dict, pokedex: dict, image_root: Path, sprite_dir: str) -> list[dict]:
    """In-battle form changes (Showdown's battleOnly, e.g. Palafin-Hero); Megas are separate."""
    base = pokedex[to_id(entry.get("baseSpecies", entry["name"]))]
    result = []
    for name in base.get("otherFormes", []):
        form = pokedex[to_id(name)]
        owners = form.get("battleOnly")
        owners = owners if isinstance(owners, list) else [owners]
        if is_mega(name) or entry["name"] not in owners:
            continue
        sprite = f"{sprite_dir}/{to_id(form['baseSpecies'])}-{to_id(form['forme'])}.png"
        result.append({
            "name": form["name"],
            "forme": form["forme"],
            **battle_data(form),
            "image_path": sprite if (image_root / sprite).is_file() else None,
        })
    return result


def build(
    csv_path: Path,
    pokedex: dict,
    image_root: Path,
    learnsets: dict[str, dict[str, str]] | None = None,
    moves_index: dict[str, dict] | None = None,
    usage: dict[str, dict] | None = None,
    item_names: dict[str, str] | None = None,
) -> list[dict]:
    entries = []
    with csv_path.open(encoding="utf-8-sig", newline="") as stream:
        for row in csv.DictReader(stream):
            # Catalog sprites use Showdown sprite names, e.g. raichu-alola.png.
            image = PurePosixPath(row["image_path"].strip().replace("\\", "/"))
            entry = pokedex.get(to_id(image.stem))
            if entry is None:
                raise ValueError(f"No Showdown entry for {row['species']} {row['form']!r}")
            battle_forms = battle_forms_for(entry, pokedex, image_root, str(image.parent))
            item = {
                "dex": int(row["dex"]),
                "form": row["form"].strip(),
                "showdown_name": entry["name"],
                **battle_data(entry),
                "megas": megas_for(entry, pokedex, image_root, str(image.parent)),
                "battle_forms": battle_forms,
                # Showdown's name for the form a change starts from, e.g. Palafin's "Zero".
                "base_forme": entry.get("baseForme") if battle_forms else None,
            }
            if learnsets is not None and moves_index is not None:
                item["moves"] = learnset_for(entry, learnsets, moves_index)
                if usage is not None:
                    item["default_set"] = default_set_for(
                        entry, item["megas"], item["moves"], usage, pokedex, moves_index,
                        item_names or {},
                    )
            entries.append(item)
    return entries


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("csv", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--image-root", required=True, type=Path)
    parser.add_argument("--source", type=Path, help="Use a downloaded pokedex.json instead")
    parser.add_argument("--moves-source", type=Path, help="Use a downloaded moves.json instead")
    parser.add_argument(
        "--tables-source", type=Path, help="Use a downloaded teambuilder-tables.js instead"
    )
    parser.add_argument(
        "--move-text-source", type=Path, help="Use a downloaded moves.ts text file instead"
    )
    parser.add_argument("--items-source", type=Path, help="Use a downloaded items.js instead")
    parser.add_argument(
        "--usage-source", type=Path, help="Use a downloaded Smogon chaos usage JSON instead"
    )
    parser.add_argument(
        "--usage-month", help="Usage-stat month such as 2026-11 (default: newest published)"
    )
    parser.add_argument(
        "--usage-cutoff", type=int, default=USAGE_CUTOFF,
        help=f"Usage-stat rating cutoff: 0, 1500, 1630, or 1760 (default: {USAGE_CUTOFF})",
    )
    args = parser.parse_args()
    try:
        pokedex = (
            json.loads(args.source.read_text(encoding="utf-8"))
            if args.source
            else json.loads(fetch_text(SOURCE_URL))
        )
        moves_data = (
            json.loads(args.moves_source.read_text(encoding="utf-8"))
            if args.moves_source
            else json.loads(fetch_text(MOVES_URL))
        )
        tables_js = (
            args.tables_source.read_text(encoding="utf-8")
            if args.tables_source
            else fetch_text(TABLES_URL)
        )
        move_text_ts = (
            args.move_text_source.read_text(encoding="utf-8")
            if args.move_text_source
            else fetch_text(MOVE_TEXT_URL)
        )
        items_js = (
            args.items_source.read_text(encoding="utf-8")
            if args.items_source
            else fetch_text(ITEMS_URL)
        )
        if args.usage_source:
            usage_url = str(args.usage_source)
            usage_data = json.loads(args.usage_source.read_text(encoding="utf-8"))
        else:
            usage_url, usage_data = fetch_usage(USAGE_FORMAT, args.usage_cutoff, args.usage_month)
        champions = parse_champions_table(tables_js)
        descriptions = parse_move_descriptions(move_text_ts)
        moves_index = build_moves(moves_data, champions, descriptions)
        learnsets = champions["learnsets"]
        entries = build(
            args.csv, pokedex, args.image_root, learnsets, moves_index,
            usage_data["data"], parse_item_names(items_js),
        )
        used_names = {move_name for entry in entries for move_name in entry.get("moves", [])}
        catalog_moves = sorted(
            (move for move in moves_index.values() if move["name"] in used_names),
            key=lambda m: m["name"].lower(),
        )
    except (OSError, ValueError, KeyError) as exc:
        print(f"Snapshot failed: {exc}", file=sys.stderr)
        raise SystemExit(1) from None
    snapshot = {
        "source": SOURCE_URL,
        "usage_source": usage_url,
        "moves": catalog_moves,
        "pokemon": entries,
    }
    args.output.write_text(json.dumps(snapshot, indent=1, ensure_ascii=False) + "\n",
                           encoding="utf-8")
    megas = sum(len(e["megas"]) for e in entries)
    forms = sum(len(e["battle_forms"]) for e in entries)
    sets = sum(1 for e in entries if e.get("default_set"))
    print(
        f"Saved details for {len(entries)} Pokémon, {megas} Mega Evolutions, {forms} battle "
        f"forms, {len(catalog_moves)} moves, and {sets} default sets from {usage_url}."
    )


if __name__ == "__main__":
    main()
