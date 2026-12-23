# Groundwork: tasks and pages

**Live site: https://201801057.github.io/task-tracker/**

A personal workspace that combines project tracking, in the style of Plane, with pages, in the style of Notion.

## Tasks

- Projects with numbered tasks (`WEB-12`), states, priorities, labels, start and due dates, estimates, subtasks, blockers, comments and history
- Repeating tasks: finishing one creates the next
- List, board, table, calendar and timeline layouts, with drag and drop, grouping, sorting, filters and saved views
- Cycles with a burndown chart, modules, and insights for each project
- Quick add: `Book dentist @fri !high #health`

## Pages

- Nested pages made of blocks: headings, checklists, lists, quotes, callouts, code, dividers and linked tasks
- Type `/` to choose a block, or use Markdown shortcuts such as `## ` and `- `
- Turn any line into a tracked task
- Templates for meeting notes, weekly plans and tech specs, plus Markdown export

Press `?` in the app for keyboard shortcuts.

## Your data

Everything is stored in your browser's local storage. There is no server, account or tracking, and nothing you enter is uploaded. Clearing the browser's site data deletes your work, so download a backup regularly. To move to another device, import that backup there.

Not included, because they need a server or accounts: teamwork, assigning people, syncing between devices, notifications and file uploads.

## Run it locally

Open `index.html` in a browser. There is nothing to install or build.

Run the tests with Node 20 or later:

```bash
node --test
```

Pushing to `main` updates the live site.
