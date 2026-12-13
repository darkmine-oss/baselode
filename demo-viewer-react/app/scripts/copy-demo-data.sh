#!/bin/sh
# Copy the demo data the app fetches from /data/ into public/data/.
# The files live in the repository's test/data (public/ is not committed);
# both `npm run copy-data` and the Vercel build use this one list.
set -e

app_dir=$(cd "$(dirname "$0")/.." && pwd)
data_dir="$app_dir/../../test/data"
public_dir="$app_dir/public/data"

copy() {
  # copy <destination folder under public/data> <file under test/data>...
  destination="$public_dir/$1"
  shift
  mkdir -p "$destination"
  for file in "$@"; do
    cp "$data_dir/$file" "$destination/"
  done
}

copy gswa \
  gswa/gswa_sample_collars.csv \
  gswa/gswa_sample_assays.csv \
  gswa/gswa_sample_geology.csv \
  gswa/gswa_sample_survey.csv \
  gswa/gswa_sample_structure.csv \
  gswa/gswa_sample_geophysics.csv \
  gswa/demo_gswa_precomputed_desurveyed.csv

copy blockmodel blockmodel/demo_blockmodel.csv

copy grade_blocks grade_blocks/demo_grade_blocks.json
