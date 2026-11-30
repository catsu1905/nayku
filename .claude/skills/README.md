# Skills for the ZYX project

The coding agent picks up the skills in this folder automatically when the project is opened.

- `ui-ux-pro-max/`: picks styles, colours, fonts and UX rules (with a searchable dataset, run with Python 3:
  `python3 .claude/skills/ui-ux-pro-max/scripts/search.py "<keyword>" --domain style|color|typography|ux`).
  Source: https://github.com/nextlevelbuilder/ui-ux-pro-max-skill (MIT). Only the main skill is kept; the web/slide/banner sets are left out.
- Emil Kowalski's animation and design skills (`animate-expo`, `gestures`, `mobile-native`, `apple-design`,
  `improve-animations`, `review-animations`, `animation-performance`...).
  Source: https://github.com/emilkowalski/skills (MIT). For this app (Expo / React Native) use `animate-expo`, not `animate` (the web version).
- `speckit-*/`: Spec Kit (spec → plan → tasks → implement for new features), together with the `.specify/` folder
  (spec/plan/tasks templates, shared rules in `memory/constitution.md`, bash scripts). Flow: `/speckit-constitution` → `/speckit-specify`
  → (`/speckit-clarify`) → `/speckit-plan` → `/speckit-tasks` → (`/speckit-analyze`) → `/speckit-implement`.
  Source: https://github.com/github/spec-kit (MIT), installed with `uv tool install specify-cli`, then `specify init --here --integration claude`
  (version 1.4.3). To update: run that init command again (add `--force`).

To update the other skills: clone the two repos above again and copy the matching folders over these ones.
