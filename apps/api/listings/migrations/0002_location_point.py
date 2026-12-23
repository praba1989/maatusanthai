"""Adds a PostGIS point generated from latitude and longitude, with a spatial index for distance search."""

from django.db import migrations


class Migration(migrations.Migration):
    dependencies = [
        ("core", "0001_postgis"),
        ("listings", "0001_initial"),
    ]

    operations = [
        migrations.RunSQL(
            sql="""
                ALTER TABLE listings ADD COLUMN location geography(Point, 4326)
                    GENERATED ALWAYS AS (
                        CASE WHEN latitude IS NULL OR longitude IS NULL THEN NULL
                        ELSE ST_SetSRID(ST_MakePoint(longitude::float8, latitude::float8), 4326)::geography END
                    ) STORED;
                CREATE INDEX listings_location_gist ON listings USING gist (location);
            """,
            reverse_sql="""
                DROP INDEX IF EXISTS listings_location_gist;
                ALTER TABLE listings DROP COLUMN IF EXISTS location;
            """,
        ),
    ]
