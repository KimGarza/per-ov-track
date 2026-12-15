# Publish a Terms of Service version

The prelaunch replacement uses the existing `2026-12-02` version, so it does not reset existing acceptance. Before publishing a future version, release app builds that load the active document from `GET /terms/current`. Older builds can continue until publication, then need an update because their acceptance buttons only know the original version.

Store the complete new copy as an array of heading and body pairs. Insert a new version and update the single publication row in the same transaction, using the authorized database maintainer connection. Prepare and review the text and test this in dev first. The application role can read publication settings and record assent but cannot publish revisions.

```sql
BEGIN;
INSERT INTO terms_documents (version, effective_date, sections)
VALUES ('2027-01-01', 'January 1, 2027',
        '[["Heading", "Replace this example with the complete reviewed Terms of Service."]]'::jsonb);
UPDATE terms_publication SET version = '2027-01-01' WHERE singleton;
COMMIT;
```

Use a new identifier for every future publication. Do not edit a previously published version or change the publication pointer back to a previously accepted version for a new policy. Updating the pointer takes effect when the server receives the next authenticated request. Existing offline grants cannot learn about a change until they reconnect or the grant expires. The server stops issuing offline grants to accounts with outstanding acceptance.
