"""Build offline fleet snapshots and the initial, immutable PocketBase migration seed."""
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PUBLIC = ROOT / 'public/network'
SOURCES = ROOT / 'scripts/fleet_sources.json'
sources = json.loads(SOURCES.read_text())
fleet = json.loads((PUBLIC / 'fleet.json').read_text())
ns = json.loads((ROOT / 'app/lib/data/bus_models.json').read_text())


def snapshot(city):
    bg = city == 'belgrade'
    models = list(sources[city])
    vehicles = list(fleet['vehicles']) if bg else []
    if bg:
        # Preserve older bus records while offering the reviewed electric classification.
        yutong = next(v for v in vehicles if v["vehicleId"] == "П72002")
        vehicles.append({**yutong, "mode":"electric_bus"})
    def add(name, mode, size='', operator='', source='', status='preset'):
        if not any(m['name'].casefold() == name.casefold() and m['mode'] == mode and (
                not operator or m['operatorId'] == operator) for m in models):
            models.append(dict(name=name, mode=mode, size=size, operatorId=operator, source=source, status=status))
    for v in vehicles:
        add(v['model'], v['mode'], v['size'], v['operatorId'],
            'https://beograd.prometko.si/info/vehicles',
            'preset' if v['vehicleId'] == 'П72002' and v['mode'] == 'bus' else 'documented')
    for mode, names in (fleet['models'] if bg else {'bus': ns['models']}).items():
        for name in names:
            add(name, mode)
    seen = set()
    for m in models:
        assert set(m) == {'name', 'mode', 'size', 'operatorId', 'source', 'status'}
        assert m['mode'] in (fleet['modes'] if bg else ['bus'])
        assert m['size'] in ('', 'Single', 'Double')
        assert m['status'] in ('preset', 'documented', 'historical')
        assert not m['source'] or m['source'].startswith('https://')
        key = (m['name'].casefold(), m['mode'], m['operatorId'].casefold())
        assert key not in seen, key
        seen.add(key)
    data = dict(schemaVersion=1, networkId=city, sizes=['Single','Double'], models=models, vehicles=vehicles)
    data['version'] = 'fleet-' + hashlib.sha256(json.dumps(data, ensure_ascii=False).encode()).hexdigest()[:20]
    (PUBLIC / f'fleet-{city}.json').write_text(json.dumps(data, ensure_ascii=False, indent=2)+'\n')
    print(city, data['version'], len(models), 'models')
    return data


catalogs = [snapshot(city) for city in ('novi_sad', 'belgrade')]
# Freeze this migration at first release. Subsequent edits use the admin collections.
migration = ROOT / 'pocketbase/pb_migrations/1794009606_fleet.js'
if not migration.exists():
    template = (ROOT / 'scripts/fleet_migration.js.in').read_text()
    migration.write_text(template.replace('/*SEED*/', json.dumps(catalogs, ensure_ascii=False, indent=2)))
