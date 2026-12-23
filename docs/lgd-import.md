# Importing places from LGD

The Local Government Directory (https://lgdirectory.gov.in) publishes villages with their
sub-district (taluk), district and state codes. MaatuSanthai matches places **by LGD code only**.

## Get the file

Download the village list for Tamil Nadu (or only the pilot district) as CSV. The importer accepts the
usual LGD headers, for example `State Code`, `District Code`, `Sub-District Code`, `Village Code`, and the
`... Name (In English)` / `... Name (In Local)` columns. Optional `Latitude` / `Longitude` columns fill
village centres. Headers are matched without case, spaces or punctuation.

## Run it

```bash
# 1. Dry run: writes nothing, prints what would change and what is missing
python manage.py import_lgd villages.csv --report lgd-report.txt
# 2. Read the report: villages without a taluk, places without a Tamil name, conflicting lines
# 3. Apply
python manage.py import_lgd villages.csv --apply
# 4. Run again: it must say "No changes"
python manage.py import_lgd villages.csv
```

On the server, prefix the commands with
`docker compose -f deploy/docker-compose.yml --env-file deploy/.env exec api`, after copying the file
into the container (`docker compose cp villages.csv api:/tmp/`).

## Rules

* A changed name with the same code updates the place; nothing is matched by name.
* A place without a Tamil name in the file keeps the Tamil name it already has. A new one shows the
  English name until a person adds the Tamil spelling (in the admin panel, Locations).
* `--deactivate-missing` turns **off** taluks and villages of the imported districts that the file no
  longer lists. Places are never deleted, because old posts point to them.
* Imported places stop being "sample" places. Sample places not in the file stay until you turn them off.
* A person must check village names and Tamil spellings for the pilot district before launch.
