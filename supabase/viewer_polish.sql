-- Viewer polish (Nov 2026): text beside the company logo, and a see-through
-- control for the scene menu panel.
--
--   company_logo_text   {"text","font","bold","italic","size","color"} for the line
--                       of text shown to the right of the company logo in the header
--                       strip. Null = no text. Kept small on purpose.
--   menu_panel_opacity  0.1 to 1, how solid the open menu panel's frosted-glass fill is
--                       (lower = more see-through). Null = the standard look.
--
-- Both are additive and nullable: nothing existing changes. Run once in
-- Supabase -> SQL editor. Safe to re-run.

alter table public.tours
  add column if not exists company_logo_text jsonb
    check (company_logo_text is null or pg_column_size(company_logo_text) < 2048);

alter table public.tours
  add column if not exists menu_panel_opacity double precision
    check (menu_panel_opacity is null or (menu_panel_opacity >= 0.1 and menu_panel_opacity <= 1));

notify pgrst, 'reload schema';
