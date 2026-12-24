# Step 4 of 4. Writes epa-arithmetic.json: every division in SWMM's source that EPA's Windows build computes as a
# multiplication, as edits to the source, from the verdicts read in Microsoft's compiler listing (trace.py) and the few
# places read by hand (manual.json). With "copy=<folder>" it also writes the edited source, to try it.
# Usage: python -I makelist.py <solver folder> <verdicts.json> ../epa-arithmetic.json [copy=<folder>]
import sys, os, re, json, shutil, hashlib, collections
here = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, here)
from cexpr import mask, close, divisions
src, vpath, out = sys.argv[1:4]
copy = next((a[5:] for a in sys.argv[4:] if a.startswith('copy=')), None)
verdicts = json.load(open(vpath))
manual = json.load(open(os.path.join(here, 'manual.json')))
by_hand = {(m['file'], m['line']) for m in manual}
# names the preprocessor replaces by a number
constants = set()
for root in (src, os.path.join(src, 'include')):
    for n in os.listdir(root):
        if n.endswith(('.c', '.h')):
            for m in re.finditer(r'(?m)^[ \t]*#define[ \t]+(\w+)[ \t]+\(?-?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?\)?[ \t]*(//.*|/\*.*)?\r?$', open(os.path.join(root, n), encoding='latin-1').read()):
                constants.add(m.group(1))
NUMBER = re.compile(r'^\(?\s*-?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?[fF]?\s*\)?$')
# single precision, where the listing shows it under an addition
FORCED = {('output.c', 619): 'recipf'}

def how(row, right):
    """What the compiler made of this division: 'constant', 'reciprocal', 'power', or None when it stayed a division."""
    seen = set(row['verdicts'])
    if (row['file'], row['line']) in FORCED: seen = {FORCED[(row['file'], row['line'])]}
    if not seen or (row['file'], row['line']) in by_hand: return None
    single = bool(seen & {'recipf', 'constf'})
    constant = bool(NUMBER.match(right)) or right in constants
    if seen <= {'const', 'inner-const', 'constf'}: return ('constant' if constant else 'reciprocal', single)
    if seen <= {'recip', 'recipf'}: return ('reciprocal', single)
    if constant and seen <= {'const', 'inner-const', 'mul?', 'recip', 'call', 'other:addsd'}: return ('constant', single)
    if right.startswith('pow') and 'mul?' in seen and seen <= {'mul?', 'call'}: return ('power', single)
    # a multiplication the reader of the listing could not follow: two values at once, or a reciprocal kept on the stack
    if not constant and not right.startswith('pow') and seen & {'mul?', 'recip', 'inner-recip'} and seen <= {'mul?', 'recip', 'inner-recip', 'inner-const', 'call', 'recipf'}:
        return ('reciprocal', single)
    return None

sha = lambda text: hashlib.sha256(text.encode('latin-1')).hexdigest()
squeeze = lambda text: ' '.join(text.split())
files, total = collections.OrderedDict(), collections.Counter()
if copy:
    if os.path.exists(copy): shutil.rmtree(copy)
    shutil.copytree(src, copy)
for name in sorted({r['file'] for r in verdicts} | {m['file'] for m in manual}):
    # line ends as Linux has them, whatever git wrote on this computer: the places are counted in that text
    text = open(os.path.join(src, name), encoding='latin-1', newline='').read().replace('\r\n', '\n'); code = mask(text)
    found = divisions(text)
    edits, changes = [], []
    for k, d in enumerate(found):
        row = next(r for r in verdicts if r['key'] == f'{name}:{d["line"]}:{k}')
        right = squeeze(text[d['right']:d['end']])
        verdict = how(row, right)
        if verdict is None: continue
        kind, single = verdict; one = '1.0f' if single else '1.0'; at = d['pos']
        if kind == 'power':
            a = code.index('(', d['right']); b = close(code, a) - 1
            depth, comma = 0, None
            for q in range(a + 1, b):
                if code[q] in '([': depth += 1
                elif code[q] in ')]': depth -= 1
                elif code[q] == ',' and depth == 0: comma = q
            mine = [(at, 1, 1, '*'), (comma + 1, 0, 0, ' -('), (b, 0, 0, ')')]
        elif d['kind'] == '/': mine = [(at, 1, 1, f'* ({one} / '), (d['end'], 0, 0, ')')]
        else: mine = [(at, 2, 1, f'*= ({one} / ('), (d['end'], 0, 0, '))')]
        now = text[d['left']:d['end']]
        for p, cut, _, put in sorted(mine, reverse=True): now = now[:p - d['left']] + put + now[p - d['left'] + cut:]
        changes.append(dict(line=d['line'], was=squeeze(text[d['left']:d['end']]), now=squeeze(now), how=kind))
        edits += mine; total[kind] += 1
    starts = [0] + [m.end() for m in re.finditer('\n', text)]
    for m in manual:
        if m['file'] != name: continue
        line = text[starts[m['line'] - 1]:starts[m['line']]]
        assert line.count(m['old']) == 1, (m, line)
        edits.append((starts[m['line'] - 1] + line.index(m['old']), len(m['old']), 1, m['new']))
        changes.append(dict(line=m['line'], was=m['old'], now=m['new'], how='by hand: ' + m['why'])); total['by hand'] += 1
    if not edits: continue
    # from the end of the file backwards; where two meet, the bracket that closes comes before the operator that follows
    edits.sort(key=lambda e: (e[0], e[2]), reverse=True)
    after = text
    for at, cut, _, put in edits: after = after[:at] + put + after[at + cut:]
    files[name] = dict(before=sha(text), after=sha(after), changes=sorted(changes, key=lambda c: c['line']), edits=[[at, cut, put] for at, cut, _, put in edits])
    if copy: open(os.path.join(copy, name), 'w', encoding='latin-1', newline='').write(after)
doc = collections.OrderedDict()
doc['about'] = ("Divisions in the source of EPA SWMM that EPA's Windows build computes as multiplications. build.mjs writes them "
                "into its copy of the source, so that the browser's engine rounds as EPA's program does. Made by "
                "engine/arithmetic/makelist.py from the listing of Microsoft's compiler; engine/README.md has the method. "
                "An edit is [where in the file, how many characters go, what comes], counted in the file with Linux line ends; they apply in the order given.")
doc['swmm'] = 'v5.2.4, commit 7952ca837988b1c32f791812eccc9fd64547e093'
doc['counts'] = dict(total)
doc['files'] = files
with open(out, 'w', encoding='utf-8', newline='\n') as f:
    f.write('{\n')
    for key in ('about', 'swmm', 'counts'): f.write(f'  {json.dumps(key)}: {json.dumps(doc[key])},\n')
    f.write('  "files": {\n')
    for i, (name, file) in enumerate(files.items()):
        f.write(f'    {json.dumps(name)}: {{\n      "before": "{file["before"]}",\n      "after": "{file["after"]}",\n      "changes": [\n')
        f.write(',\n'.join('        ' + json.dumps(c) for c in file['changes']))
        f.write('\n      ],\n      "edits": [' + ', '.join(json.dumps(e) for e in file['edits']) + ']\n    }' + (',' if i < len(files) - 1 else '') + '\n')
    f.write('  }\n}\n')
print(dict(total), 'in', len(files), 'files;', os.path.getsize(out), 'bytes')
