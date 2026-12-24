# Step 1 of 4. Makes a copy of SWMM's source in which every division also writes its result to a slot of its own, so that
# the compiler's listing shows how each division was computed. The copy is only compiled and read, never run for numbers.
# Usage: python -I mark.py <solver folder> <copy folder> <sites.json>
import sys, os, json, shutil
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from cexpr import divisions
src, dst, out = sys.argv[1:4]
if os.path.exists(dst): shutil.rmtree(dst)
shutil.copytree(src, dst)
table, n = [], 0
for name in sorted(os.listdir(src)):
    if not name.endswith('.c'): continue
    text = open(os.path.join(src, name), encoding='latin-1', newline='').read()
    ins = []
    for k, d in enumerate(divisions(text)):
        key = f'{name}:{d["line"]}:{k}'
        row = dict(key=key, file=name, line=d['line'], kind=d['kind'], pos=d['pos'], right=d['right'], end=d['end'], note=d['note'],
                   text=' '.join(text[d['left']:d['end']].split())[:110], tag=0)
        table.append(row)
        if d['note'] or d['kind'] == '?': continue
        n += 1; row['tag'] = n
        if d['kind'] == '/':
            ins.append((d['left'], 1, -d['end'], f'(TAGV[{n}] = '))
            ins.append((d['end'], 0, -d['left'], ')'))
        else:
            lhs = text[d['left']:d['pos']].strip()
            ins.append((d['pos'], 1, 0, f'= (TAGV[{n}] = {lhs} / ('))
            ins.append((d['pos'], 2, 0, None))             # drop the two characters of the operator
            ins.append((d['end'], 0, 0, '))'))
    # insert from the end backwards; at one place the outer division opens first and closes last
    out_text = text
    for at, order, tie, what in sorted(ins, key=lambda x: (x[0], x[1], x[2]), reverse=True):
        if what is None: out_text = out_text[:at] + out_text[at + 2:]
        else: out_text = out_text[:at] + what + out_text[at:]
    open(os.path.join(dst, name), 'w', encoding='latin-1', newline='').write(out_text)
# an ordinary array that an exported function can read, so the compiler must keep every store but treats it like any other
open(os.path.join(dst, 'tagv.h'), 'w').write('extern double TAGV[];\n')
open(os.path.join(dst, 'tagv.c'), 'w').write(f'double TAGV[{n + 8}];\n__declspec(dllexport) double tagv_read(int i) {{ return TAGV[i]; }}\n')
json.dump(table, open(out, 'w'), indent=0)
print(len(table), 'divisions found in functions;', n, 'watched;', sum(1 for r in table if r['note']), 'left alone:',
      ', '.join(sorted({r['note'][:24] for r in table if r['note']})))
