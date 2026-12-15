#!/usr/bin/env python3
"""Build a local Alpha Dungeon bootstrap OR replay pack from existing OHLCV files."""
import argparse
import csv
from datetime import datetime, timezone
from hashlib import sha256
import io
import json
from math import isfinite
from pathlib import Path
import re
import sys
import zipfile

DAY = 86400000
START, SPLIT, END = '2018-01-01', '2026-01-01', '2027-01-01'
SYMBOLS = ('BTC', 'ETH', 'SOL')
BINANCE_TERMS = 'https://github.com/binance/binance-public-data/blob/master/TERMS_AND_CONDITIONS.md'
# Downloaded inputs and generated outputs remain local; no fetch/upload implied.
ARCHIVE = 'https://data.binance.vision/data/spot/monthly/klines'
MAX_RAW = 12 * 1024 * 1024
HEADER = ['time', 'open', 'high', 'low', 'close', 'volume']


def day(value):
    if not re.fullmatch(r'\d{4}-\d{2}-\d{2}', value):
        raise ValueError(f'not a UTC date: {value!r}')
    return int(datetime.fromisoformat(value).replace(tzinfo=timezone.utc).timestamp() * 1000)


def digits(s):
    if not re.fullmatch(r'[0-9]{1,16}', s):
        raise ValueError('bad timestamp')
    return int(s)


def epoch(s):
    if re.fullmatch(r'[0-9]{13}', s):
        return digits(s)
    return day(s)


def small(path, limit=MAX_RAW):
    with path.open('rb') as f:
        data = f.read(limit + 1)
    if len(data) > limit:
        raise ValueError('source file too large')
    return data


def bar(t, ohlcv):
    if t % DAY:
        raise ValueError('daily candle open must be UTC midnight')
    if not all(re.fullmatch(r'[0-9]+(?:\.[0-9]+)?', s) for s in ohlcv):
        raise ValueError('malformed numeric OHLCV')
    o, h, l, c, v = map(float, ohlcv)
    if not all(isfinite(x) for x in (o, h, l, c, v)) or min(o, h, l, c) <= 0 or v < 0:
        raise ValueError('non-finite or out-of-domain OHLCV')
    if l > min(o, c) or h < max(o, c):
        raise ValueError('invalid OHLC envelope')
    return dict(zip(HEADER, (t, o, h, l, c, v)))


def read_csv(data):
    reader = csv.reader(io.StringIO(data.decode('utf-8-sig')), strict=True)
    if next(reader, None) != HEADER:
        raise ValueError('CSV requires exact header: ' + ','.join(HEADER))
    rows = []
    for cols in reader:
        if len(cols) != len(HEADER):
            raise ValueError('unexpected CSV column count')
        rows.append(bar(epoch(cols[0]), cols[1:]))
    return rows


def read_binance(path, data, symbol):
    match = re.fullmatch(rf'{symbol}USDT-1d-(\d{{4}}-\d{{2}})\.zip', path.name)
    if not match:
        raise ValueError('expected matching SYMBOLUSDT-1d-YYYY-MM.zip')
    digest = sha256(data).hexdigest()
    receipt = small(path.with_name(path.name + '.CHECKSUM'), 1024).decode('ascii').strip()
    if not re.fullmatch(rf'{digest}[ \t]+\*?{re.escape(path.name)}', receipt, re.I):
        raise ValueError(f'failed archive checksum: {path.name}')
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        members = archive.infolist()
        if len(members) != 1 or members[0].filename != path.stem + '.csv' or members[0].file_size > MAX_RAW:
            raise ValueError('unexpected Binance zip member or uncompressed size')
        raw = archive.read(members[0])
    rows = []
    for cols in csv.reader(io.StringIO(raw.decode('ascii')), strict=True):
        if len(cols) != 12:
            raise ValueError('unexpected Binance candle column count')
        opened = digits(cols[0])
        folded = digits(cols[6])
        # Spot data switches to microseconds beginning Jan 1, 2025.
        scale = 1000 if match[1] >= '2025-01' else 1
        if opened % scale or folded != opened + DAY * scale - 1:
            raise ValueError('unexpected Binance open/close timestamp or resolution')
        t = opened // scale
        if datetime.fromtimestamp(t / 1000, timezone.utc).strftime('%Y-%m') != match[1]:
            raise ValueError('candle does not belong to archive month')
        rows.append(bar(t, cols[1:6]))
    url = f'{ARCHIVE}/{symbol}USDT/1d/{path.name}'
    return rows, {'archiveURL': url, 'checksumURL': url + '.CHECKSUM', 'sha256': digest}


def compile_pack(inputs, *, mode, start, end, kind='csv', source=None, license=None, as_of=None, quote='USD'):
    if mode not in ('bootstrap', 'replay') or kind not in ('csv', 'binance'):
        raise ValueError('unknown pack or source type')
    start_ms, end_ms = day(start), day(end)
    ceiling = day(as_of or datetime.now(timezone.utc).date().isoformat())
    if not start_ms < end_ms <= ceiling:
        raise ValueError('dates must increase and the exclusive end cannot exceed the last completed UTC day boundary')
    if mode == 'bootstrap' and not day(START) <= start_ms < end_ms <= day(SPLIT):
        raise ValueError('bootstrap date range must be within 2018–2025 UTC')
    if mode == 'replay' and not day(SPLIT) <= start_ms < end_ms <= day(END):
        raise ValueError('replay date range must be within calendar 2026 UTC')
    if kind == 'csv':
        if not source or not license or not source.strip() or not license.strip() or len(source) > 400 or len(license) > 500:
            raise ValueError('CSV requires a source and license statement; these declarations are not verified')
    else:
        source = 'Binance Vision spot USDT daily OHLCV (local use; no affiliation)'
        license = 'CC BY-NC-SA 4.0 plus Binance Vision Dataset Terms: ' + BINANCE_TERMS
    if mode == 'bootstrap' and kind == 'csv' and quote not in ('USD', 'USDT', 'USDC'):
        raise ValueError('bootstrap quote must be USD, USDT or USDC')
    inputs = list(inputs)
    if not inputs or mode == 'replay' and len({symbol for symbol, _ in inputs}) != 1:
        raise ValueError('provide at least one input; Replay takes exactly one asset')
    scanned, kept, manifests = {}, {}, {}
    for symbol, path in inputs:
        if symbol not in SYMBOLS:
            raise ValueError('use explicitly labeled BTC, ETH, or SOL inputs')
        data = small(path)
        if kind == 'binance':
            rows, note = read_binance(path, data, symbol)
        else:
            rows, note = read_csv(data), {'name': path.name, 'sha256': sha256(data).hexdigest()}
        if not rows:
            raise ValueError('empty source file')
        before = None
        for row in rows:
            t = row['time']
            if before is not None and t <= before:
                raise ValueError(f'non-increasing source chronology for {symbol}')
            before = t
            seen = scanned.setdefault(symbol, set())
            # Other partitions are rejected, not merely omitted. Do not mix the files.
            if mode == 'bootstrap' and t >= day(SPLIT) or mode == 'replay' and t < day(SPLIT):
                raise ValueError('source includes bars belonging to the other partition')
            if t in seen:
                raise ValueError(f'duplicate timestamp for {symbol}')
            seen.add(t)
            if start_ms <= t < end_ms:
                kept.setdefault(symbol, []).append(row)
        manifests.setdefault(symbol, []).append(note)
    if kept.keys() != scanned.keys():
        raise ValueError('input symbol without bars in selected range')
    coverage = {}
    for symbol, rows in kept.items():
        rows.sort(key=lambda row: row['time'])
        times = [r['time'] for r in rows]
        if len(times) < (16 if mode == 'bootstrap' else 2) or any(b - a != DAY for a, b in zip(times, times[1:])):
            raise ValueError(f'insufficient or non-contiguous daily coverage for {symbol}')
        coverage[symbol] = {'firstOpen': times[0], 'endExclusive': times[-1] + DAY, 'bars': len(times)}
    metadata = {'sourceKind': kind, 'instrumentQuote': 'USDT' if kind == 'binance' else quote,
                'requestedRange': [start, end], 'coverage': coverage, 'files': manifests,
                'dataIsLocal': True, 'partitionPolicy': 'train-before-2026-v1'}
    if mode == 'bootstrap':
        return {'schema': 'alpha-dungeon.bootstrap.v1', 'trainingBefore': SPLIT,
                'trainEnd': day(SPLIT), 'source': source, 'license': license, 'intervalMs': DAY,
                'series': kept, 'metadata': metadata}
    symbol, rows = next(iter(kept.items()))
    return {'version': 1, 'source': f'{source} — {symbol}', 'license': license,
            'bars': [{**r, 'openTime': r['time'], 'time': r['time'] + DAY - 1} for r in rows],
            'metadata': metadata}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('mode', choices=['bootstrap', 'replay'])
    parser.add_argument('--format', choices=['csv', 'binance'], default='csv')
    parser.add_argument('--start', required=True, help='UTC first eligible bucket open YYYY-MM-DD')
    parser.add_argument('--end', required=True, help='UTC exclusive upper bound YYYY-MM-DD')
    parser.add_argument('--input', action='append', required=True, metavar='SYMBOL=PATH')
    parser.add_argument('--source')
    parser.add_argument('--license')
    parser.add_argument('--quote', default='USD', help='CSV quote currency; defaults to USD (bootstrap: USD, USDT or USDC)')
    parser.add_argument('--output', type=Path, required=True, help='new file, outside repo recommended')
    a = parser.parse_args()
    try:
        paths = []
        for value in a.input:
            symbol, separator, path = value.partition('=')
            if not separator or not path:
                raise ValueError('expected --input SYMBOL=PATH')
            paths.append((symbol, Path(path)))
        pack = compile_pack(paths, mode=a.mode, start=a.start, end=a.end,
                            kind=a.format, source=a.source, license=a.license, quote=a.quote)
        payload = json.dumps(pack, sort_keys=True, ensure_ascii=False, allow_nan=False, separators=(',', ':')) + '\n'
        with a.output.open('xb') as f:
            f.write(payload.encode('utf-8'))
    except (OSError, ValueError, zipfile.BadZipFile, csv.Error) as e:
        print(f'Pack not written: {e}', file=sys.stderr)
        return 2
    print(json.dumps(pack['metadata']['coverage'], sort_keys=True))
    print('Local pack SHA256:', sha256(payload.encode('utf-8')).hexdigest())
    return 0


if __name__ == '__main__':
    sys.exit(main())
