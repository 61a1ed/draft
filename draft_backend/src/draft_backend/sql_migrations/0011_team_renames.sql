-- Names remain editable after the draft starts; colors still freeze at start.
CREATE OR REPLACE FUNCTION dl.can_set_team_metadata(p_team integer) RETURNS boolean
LANGUAGE sql STABLE SET search_path = pg_catalog, dl, pg_temp AS $$
    SELECT EXISTS (
        SELECT FROM team t JOIN league l ON l.id = t.league_id
        WHERE t.id = p_team AND l.deleted_at IS NULL
          AND (t.manager_user_id = user_id() OR l.commissioner_user_id = user_id())
    )
$$;

CREATE OR REPLACE FUNCTION dl.set_team_metadata(
    p_league integer,
    p_revision integer,
    p_team integer,
    p_name text,
    p_color_rgb integer
)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, dl, pg_temp AS $$
DECLARE rev integer;
        draft_started boolean;
        saved_color integer;
        normalized_name text := regexp_replace(p_name, '^[[:space:]]+|[[:space:]]+$', '', 'g');
BEGIN
    PERFORM require_writer();
    SELECT revision, started_at IS NOT NULL INTO rev, draft_started
    FROM league WHERE id = p_league AND deleted_at IS NULL;
    IF NOT FOUND THEN
        RAISE SQLSTATE 'PT404' USING MESSAGE = 'league_not_found';
    END IF;
    IF rev IS DISTINCT FROM p_revision THEN
        RAISE SQLSTATE 'PT409' USING MESSAGE = 'stale_revision';
    END IF;
    SELECT color_rgb INTO saved_color FROM team WHERE id = p_team AND league_id = p_league;
    IF NOT FOUND THEN
        RAISE SQLSTATE 'PT404' USING MESSAGE = 'team_not_found';
    END IF;
    IF NOT can_set_team_metadata(p_team)
       OR (draft_started AND p_color_rgb IS DISTINCT FROM saved_color) THEN
        RAISE SQLSTATE 'PT409' USING MESSAGE = 'action_not_permitted';
    END IF;
    IF normalized_name IS NULL OR normalized_name = '' OR p_color_rgb IS NULL
       OR p_color_rgb NOT BETWEEN 0 AND 16777215 THEN
        RAISE SQLSTATE 'PT400' USING MESSAGE = 'invalid_team_metadata';
    END IF;
    UPDATE team SET name = normalized_name, color_rgb = p_color_rgb
    WHERE id = p_team AND league_id = p_league;
    PERFORM bump(p_league);
END $$;
