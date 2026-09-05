#!/usr/bin/env python3
"""Retain the direct EIA weekly-change history without inventing source vintages."""
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import urllib.request
import xlrd

ROOT = Path(__file__).resolve().parents[1]
URL = 'https://ir.eia.gov/ngs/ngshistory.xls'


def main():
    with urllib.request.urlopen(URL, timeout=30) as response:
        raw = response.read(2_000_001)
    if len(raw) > 2_000_000:
        raise ValueError('EIA history exceeds the qualified source bound')
    book = xlrd.open_workbook(file_contents=raw)
    sheet = book.sheet_by_name('weekly_net_changes')
    if sheet.cell_value(6, 9) != 'Total Lower 48':
        raise ValueError('EIA worksheet schema changed')
    rows = []
    for i in range(7, sheet.nrows):
        event, value = sheet.cell_value(i, 0), sheet.cell_value(i, 9)
        if not isinstance(event, (int, float)) or not isinstance(value, (int, float)):
            continue
        date = xlrd.xldate_as_datetime(event, book.datemode)
        if date < datetime(2015, 6, 19):
            continue  # The publisher distinguishes earlier derived regional estimates.
        rows.append({'eventTime': date.strftime('%Y-%m-%dT00:00:00.000Z'), 'value': str(int(value)),
                     'quality': 'reported', 'sourceRelease': None, 'releasePrecision': 'unknown'})
    if len(rows) < 104:
        raise ValueError('Insufficient qualified weekly history')
    for a, b in zip(rows, rows[1:]):
        if (datetime.fromisoformat(b['eventTime']) - datetime.fromisoformat(a['eventTime'])).days != 7:
            raise ValueError('Unexpected gap in weekly history')
    output = ROOT / 'public/room-data'
    output.mkdir(parents=True, exist_ok=True)
    (output / 'eia-ngshistory.xls').write_bytes(raw)
    payload = {'schema': 'd4da.eia-storage-history/v1', 'sourceUrl': URL,
               'sourceArtifactUrl': '/room-data/eia-ngshistory.xls',
               'sourceArtifactHash': 'sha256:' + hashlib.sha256(raw).hexdigest(),
               'fetchedAt': datetime.now(timezone.utc).isoformat(timespec='milliseconds').replace('+00:00', 'Z'),
               'releaseLabel': sheet.cell_value(5, 0), 'worksheet': 'weekly_net_changes',
               'column': 'Total Lower 48', 'unit': 'Bcf',
               'licenseUrl': 'https://www.eia.gov/about/copyrights_reuse.php',
               'attribution': 'U.S. Energy Information Administration, Weekly Natural Gas Storage Report',
               'temporalLimit': 'Latest revised history fetched now; historical first-release vintages are not established.',
               'rows': rows}
    (output / 'eia-storage-history.json').write_text(json.dumps(payload, separators=(',', ':')) + '\n')
    print(json.dumps({'rows': len(rows), 'first': rows[0]['eventTime'], 'last': rows[-1]['eventTime'],
                      'sourceHash': payload['sourceArtifactHash'], 'releaseLabel': payload['releaseLabel']}))


if __name__ == '__main__':
    main()
