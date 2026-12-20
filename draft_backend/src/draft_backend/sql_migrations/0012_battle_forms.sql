-- In-battle form changes from Showdown's battleOnly formes (e.g. Palafin-Hero via
-- Zero to Hero), copied by scripts/snapshot_showdown.py. Like Megas, these are
-- calculator/display data for a draftable; reimports replace them.
CREATE TABLE dl.battle_form (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    draftable_id integer NOT NULL REFERENCES dl.draftable,
    name text NOT NULL CHECK (btrim(name) <> ''),
    forme text NOT NULL CHECK (btrim(forme) <> ''),
    types text[] NOT NULL CHECK (dl.valid_names(types, 2)),
    abilities text[] NOT NULL CHECK (dl.valid_names(abilities, 3)),
    hidden_ability text CHECK (btrim(hidden_ability) <> ''),
    hp integer NOT NULL CHECK (hp BETWEEN 1 AND 255),
    attack integer NOT NULL CHECK (attack BETWEEN 1 AND 255),
    defense integer NOT NULL CHECK (defense BETWEEN 1 AND 255),
    special_attack integer NOT NULL CHECK (special_attack BETWEEN 1 AND 255),
    special_defense integer NOT NULL CHECK (special_defense BETWEEN 1 AND 255),
    speed integer NOT NULL CHECK (speed BETWEEN 1 AND 255),
    image_hash text REFERENCES dl.asset(hash),
    UNIQUE (draftable_id, name)
);

-- Showdown's name for the form a change starts from (e.g. Palafin's "Zero").
ALTER TABLE dl.draftable ADD COLUMN base_forme text CHECK (btrim(base_forme) <> '');
