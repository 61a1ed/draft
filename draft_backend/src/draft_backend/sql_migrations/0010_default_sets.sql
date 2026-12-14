-- Most common VGC Reg M-C set per draftable from scripts/snapshot_showdown.py
-- (Smogon's Showdown usage statistics). NULL when the Pokémon has no usage;
-- replaced on catalog detail imports. Display/calculator data only.
ALTER TABLE dl.draftable
    ADD COLUMN default_set jsonb CHECK (jsonb_typeof(default_set) = 'object');
