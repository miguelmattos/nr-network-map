"""Gera os arquivos .snmprec do snmpsim a partir de topology.json.

Uso: python gen_snmprec.py topology.json <saida> <community>
Cria <saida>/<aparelho>/<community>.snmprec (no snmpsim, o nome do arquivo é a community).
Cobre SNMPv2-MIB (system), IF-MIB (ifTable/ifXTable, contadores crescentes) e LLDP-MIB (lldpLoc*/lldpRemTable).
"""
import hashlib
import json
import os
import sys

IF_TYPE_ETHERNET = 6


def mac(name):
    h = hashlib.md5(name.encode()).hexdigest()
    return '02' + h[:10]  # MAC local administrado, estável por nome


def oid_key(oid):
    return tuple(int(x) for x in oid.split('.'))


def build(dev, by_name):
    rows = []
    add = lambda oid, tag, val: rows.append((oid, tag, val))

    # SNMPv2-MIB::system
    add('1.3.6.1.2.1.1.1.0', '4', dev['sysDescr'])
    add('1.3.6.1.2.1.1.2.0', '6', dev['sysObjectID'])
    add('1.3.6.1.2.1.1.3.0', '67:numeric', 'rate=100,initial=8640000')  # sysUpTime em centésimos, crescente
    add('1.3.6.1.2.1.1.4.0', '4', 'noc@lab.local')
    add('1.3.6.1.2.1.1.5.0', '4', dev['name'])
    add('1.3.6.1.2.1.1.6.0', '4', dev.get('location', ''))
    add('1.3.6.1.2.1.1.7.0', '2', '78')

    ifs = dev['interfaces']
    add('1.3.6.1.2.1.2.1.0', '2', str(len(ifs)))
    for i, itf in enumerate(ifs, start=1):
        speed = int(itf['speed'])  # Mbps
        up = itf.get('peer') or itf['name'] in ('wan1', 'lo') or i % 2 == 1
        # tráfego simulado: % da velocidade, diferente por porta
        bps = speed * 1_000_000 * (0.02 + (i % 5) * 0.03)
        in_rate, out_rate = int(bps / 8), int(bps / 8 * 0.6)
        t = '1.3.6.1.2.1.2.2.1.'
        add(f'{t}1.{i}', '2', str(i))
        add(f'{t}2.{i}', '4', itf['name'])
        add(f'{t}3.{i}', '2', str(itf.get('type', IF_TYPE_ETHERNET)))
        add(f'{t}4.{i}', '2', '1500')
        add(f'{t}5.{i}', '66', str(min(speed * 1_000_000, 4294967295)))
        add(f'{t}6.{i}', '4x', mac(dev['name'] + itf['name']))
        add(f'{t}7.{i}', '2', '1')
        add(f'{t}8.{i}', '2', '1' if up else '2')
        add(f'{t}9.{i}', '67', '0')
        add(f'{t}10.{i}', '65:numeric', f'rate={in_rate if up else 0},wrap=1,max=4294967295')
        add(f'{t}13.{i}', '65', '0')
        add(f'{t}14.{i}', '65', '0')
        add(f'{t}16.{i}', '65:numeric', f'rate={out_rate if up else 0},wrap=1,max=4294967295')
        add(f'{t}19.{i}', '65', '0')
        add(f'{t}20.{i}', '65', '0')
        x = '1.3.6.1.2.1.31.1.1.1.'
        add(f'{x}1.{i}', '4', itf['name'])
        add(f'{x}6.{i}', '70:numeric', f'rate={in_rate if up else 0}')
        add(f'{x}10.{i}', '70:numeric', f'rate={out_rate if up else 0}')
        add(f'{x}15.{i}', '66', str(speed))
        add(f'{x}18.{i}', '4', itf.get('alias', ''))

    # LLDP-MIB: dados locais
    loc = '1.0.8802.1.1.2.1.3.'
    add(f'{loc}1.0', '2', '4')  # lldpLocChassisIdSubtype = macAddress
    add(f'{loc}2.0', '4x', mac(dev['name']))
    add(f'{loc}3.0', '4', dev['name'])
    add(f'{loc}4.0', '4', dev['sysDescr'])
    for i, itf in enumerate(ifs, start=1):
        add(f'{loc}7.1.2.{i}', '2', '5')  # lldpLocPortIdSubtype = interfaceName
        add(f'{loc}7.1.3.{i}', '4', itf['name'])
        add(f'{loc}7.1.4.{i}', '4', itf.get('alias', ''))

    # LLDP-MIB: vizinhos (índice timeMark.localPortNum.remIndex)
    rem = '1.0.8802.1.1.2.1.4.1.1.'
    for i, itf in enumerate(ifs, start=1):
        if not itf.get('peer'):
            continue
        pname, pport = itf['peer']
        peer = by_name[pname]
        pitf = next(p for p in peer['interfaces'] if p['name'] == pport)
        idx = f'0.{i}.1'
        add(f'{rem}4.{idx}', '2', '4')
        add(f'{rem}5.{idx}', '4x', mac(pname))
        add(f'{rem}6.{idx}', '2', '5')
        add(f'{rem}7.{idx}', '4', pport)
        add(f'{rem}8.{idx}', '4', pitf.get('alias', ''))
        add(f'{rem}9.{idx}', '4', pname)
        add(f'{rem}10.{idx}', '4', peer['sysDescr'])

    rows.sort(key=lambda r: oid_key(r[0]))
    return ''.join(f'{o}|{t}|{v}\n' for o, t, v in rows)


def main():
    topo_path, out_dir, community = sys.argv[1:4]
    with open(topo_path, encoding='utf-8') as f:
        topo = json.load(f)
    by_name = {d['name']: d for d in topo['devices']}
    for dev in topo['devices']:
        d = os.path.join(out_dir, dev['name'])
        os.makedirs(d, exist_ok=True)
        for old in os.listdir(d):
            if old.endswith('.snmprec'):
                os.remove(os.path.join(d, old))
        with open(os.path.join(d, f'{community}.snmprec'), 'w', encoding='utf-8') as f:
            f.write(build(dev, by_name))
        print(f"{dev['name']:<10} {dev['ip']:<13} {len(dev['interfaces'])} interfaces")


if __name__ == '__main__':
    main()
