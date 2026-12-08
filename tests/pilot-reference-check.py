"""Import actual browser downloads with bibtexparser 1.4.4 and rispy 0.10.0."""
import json
import sys
from pathlib import Path

import bibtexparser
import rispy

records = json.loads((Path(__file__).parent / "fixtures/pilot-publications.json").read_text(encoding="utf-8"))
exports = Path(sys.argv[1] if len(sys.argv) > 1 else ".npm-cache/pilot/exports")


def check_bib(record, entry):
    journal = record["type"] == "ARTICLE"
    assert entry["ENTRYTYPE"] == ("article" if journal else "inproceedings")
    assert entry["ID"] == record["slug"]
    assert entry["title"] == record["title"]
    assert entry["author"].split(" and ") == [author["citationName"] for author in record["authors"]]
    assert entry["journal" if journal else "booktitle"] == record["venue"]
    assert entry["year"] == str(record["year"])
    assert entry["volume"] == record["volume"]
    assert entry["pages"].split("--") == record["pages"]
    assert entry.get("doi") == record.get("doi")
    assert entry.get("number") == record.get("issue")
    assert entry.get("publisher") == record.get("publisher")
    assert entry.get("series") == record.get("series")
    assert (entry["editor"].split(" and ") if "editor" in entry else []) == record.get("editors", [])
    assert entry["url"] == location(record)


def check_ris(record, entry):
    journal = record["type"] == "ARTICLE"
    assert entry["type_of_reference"] == ("JOUR" if journal else "CPAPER")
    assert entry["title"] == record["title"]
    assert entry["authors"] == [author["citationName"] for author in record["authors"]]
    assert entry["journal_name" if journal else "secondary_title"] == record["venue"]
    assert entry["year"] == str(record["year"])
    assert entry["volume"] == record["volume"]
    assert [entry["start_page"], entry["end_page"]] == record["pages"]
    assert entry.get("doi") == record.get("doi")
    assert entry.get("number") == record.get("issue")
    assert entry.get("publisher") == record.get("publisher")
    assert entry.get("tertiary_title") == record.get("series")
    assert entry.get("secondary_authors", []) == record.get("editors", [])
    assert entry["urls"] == [location(record)]


def location(record):
    return "https://doi.org/" + record["doi"] if "doi" in record else record["source"]


def parse_file(base, extension):
    with (exports / (base + "." + extension)).open(encoding="utf-8") as stream:
        return bibtexparser.load(stream).entries if extension == "bib" else rispy.load(stream)


for extension, compare in [("bib", check_bib), ("ris", check_ris)]:
    for record in records:
        entries = parse_file(record["slug"], extension)
        assert len(entries) == 1, (extension, record["slug"], len(entries))
        compare(record, entries[0])
    collection = parse_file("afghanscholar-collection", extension)
    expected = [records[0], records[2]]
    assert len(collection) == len(expected), (extension, len(collection))
    for record, entry in zip(expected, collection, strict=True):
        compare(record, entry)
    print(f"PASS {extension}: three single publications and two ordered collection entries")
