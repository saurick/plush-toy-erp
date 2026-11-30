env "changes" {
  url = getenv("PLUSH_WORKBENCH_CHANGES_MIGRATION_URL")
  migration {
    dir = "file://migrations"
  }
}
