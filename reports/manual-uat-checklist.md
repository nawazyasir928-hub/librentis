# Librentis Manual UAT Checklist

**Status:** Not performed. Complete this checklist with real users and record their consent and observations; no participants or outcomes are pre-filled.

## Session details

- Date/time:
- Build/commit tested:
- Environment and URL:
- Facilitator:
- Participant identifier (use a non-sensitive code):
- Device/browser:
- Consent recorded: [ ] Yes  [ ] No

## Scenarios

For each row, mark Pass, Fail, or Not tested and record observed behavior. Do not use imported production/catalog records for create, update, or delete scenarios; use an approved test environment and clearly marked test records.

| ID | User task | Expected result | Result | Observation / defect reference |
|---|---|---|---|---|
| UAT-01 | Open the home page and navigate to Books | Page loads and navigation works | | |
| UAT-02 | Search for a known title or author | Relevant matches appear; no-match state is understandable | | |
| UAT-03 | Open a book detail page | Correct metadata and available actions appear | | |
| UAT-04 | Open an eBook with locally stored full text | Internal reader displays the stored text and controls | | |
| UAT-05 | Open an item without local full text | Reader explains that local content is unavailable | | |
| UAT-06 | Browse Research Papers and open a paper | Paper metadata and available reading content appear | | |
| UAT-07 | Search Authors and open an author profile | Author and associated catalog works are displayed | | |
| UAT-08 | Register and sign in with an approved test account | Validation is clear and the session is restored after reload | | |
| UAT-09 | Save a favourite and add a reading-list item | The selected book appears in the corresponding list after reload | | |
| UAT-10 | Open the site in two windows and perform an authorized catalog change in a test environment | Both clients show the same live library activity notification without refreshing | | |
| UAT-11 | Attempt catalog write access as a normal user | Request is denied and no catalog record changes | | |
| UAT-12 | Use the site on a narrow/mobile viewport | Navigation, cards and reader remain usable without horizontal overflow | | |

## Sign-off

- Critical defects:
- Non-critical observations:
- Retest required: [ ] Yes  [ ] No
- Participant/facilitator sign-off:
