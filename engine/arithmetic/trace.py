# Step 3 of 4. Reads the listings of the marked build: for each division, the instruction that produced its result.
#   div      a division, as written
#   recip    dividend * (1 / divisor): the compiler made the reciprocal once and multiplies by it
#   const    dividend * constant: a division by a constant became a multiplication by its reciprocal
#   inner    a factor of the dividend was multiplied by the constant or the reciprocal first
#   mul?     a multiplication this reader could not follow: two values at once, a power, a reciprocal kept on the stack
# Usage: python -I trace.py <listings folder> <sites.json> <verdicts.json>
import sys, os, re, json, collections
asm_dir, sites_path, out = sys.argv[1:4]
sites = json.load(open(sites_path))
COPY = {'movaps', 'movapd', 'movups', 'movupd', 'movsd', 'movss', 'movq', 'movdqa', 'movdqu', 'cvtss2sd', 'cvtsd2ss', 'cvtps2pd', 'cvtpd2ps',
        'unpckhpd', 'unpcklpd', 'movhlps', 'movlhps', 'shufpd', 'shufps', 'psrldq', 'movddup', 'unpcklps'}
ONE = ('__real@3ff0000000000000', '__real@3f800000', '__xmm@3ff00000000000003ff0000000000000', '__xmm@3f8000003f8000003f8000003f800000')
is_const = lambda s: '__real@' in s or '__xmm@' in s
is_slot = lambda s: bool(re.search(r'\[rsp|\$\[r[sb]p|\$\d*\[r', s))
def define(body, k, want):
    """Follows copies upwards from instruction k (exclusive). Returns (kind, op, dst, src, index)."""
    while k > 0:
        k -= 1
        o, ar = body[k]
        if o == 'label': continue
        if o == 'call':
            if want.startswith('xmm') and int(want[3:]) < 6: return ('call', o, '', '', k)
            continue
        if ',' not in ar: continue
        dst, src = [x.strip() for x in ar.split(',', 1)]
        if dst != want or o in ('comisd', 'ucomisd', 'comiss', 'ucomiss', 'cmp', 'test'): continue
        if not want.startswith('xmm') and not o.startswith('mov'): continue
        if o in COPY:
            s0 = src.split(',')[0].strip()
            if s0.startswith('xmm') or is_slot(s0): want = s0; continue
            if is_const(s0): return ('one' if any(x in s0 for x in ONE) else 'constant', o, dst, s0, k)
            return ('load', o, dst, s0, k)
        return ('op', o, dst, src, k)
    return ('unknown', '', '', '', 0)
def is_recip(body, k, operand):
    """True when the operand holds 1 / something."""
    if is_const(operand): return False
    if not (operand.startswith('xmm') or is_slot(operand)): return False
    d = define(body, k, operand)
    if d[0] != 'op' or d[1] not in ('divsd', 'divss', 'divpd', 'divps'): return False
    return define(body, d[4], d[2])[0] == 'one'
def has_const_factor(body, k, operand, depth=0):
    if is_const(operand): return 'const'
    if not (operand.startswith('xmm') or is_slot(operand)) or depth > 3: return ''
    d = define(body, k, operand)
    if d[0] == 'constant': return 'const'
    if d[0] != 'op' or d[1] not in ('mulsd', 'mulss', 'mulpd', 'mulps'): return ''
    if is_const(d[3]): return 'const'
    if is_recip(body, d[4], d[3]) or is_recip(body, d[4], d[2]): return 'recip'
    return has_const_factor(body, d[4], d[2], depth + 1) or has_const_factor(body, d[4], d[3], depth + 1)
found = collections.defaultdict(list)
for a in sorted(os.listdir(asm_dir)):
    if not a.endswith('.asm'): continue
    func, body = None, []
    for l in open(os.path.join(asm_dir, a), encoding='latin-1'):
        l = l.rstrip('\r\n')
        m = re.match(r'(\w+)\s+(PROC|ENDP)', l)
        if m: func = m.group(1) if m.group(2) == 'PROC' else None; body = []; continue
        if func is None: continue
        if re.match(r'\$\w+:', l): body.append(('label', '')); continue
        if not l.startswith('\t'): continue
        ins = l.split(';')[0].strip()
        if not ins: continue
        op, _, args = ins.partition('\t'); args = args.strip(); body.append((op, args))
        t = re.match(r'(QWORD|DWORD|XMMWORD) PTR TAGV(?:\+(\d+))?, (xmm\d+)$', args)
        if not (t and op.startswith('mov')): continue
        off = int(t.group(2) or 0); tags = [off // 8] + ([off // 8 + 1] if t.group(1) == 'XMMWORD' else [])
        d = define(body, len(body) - 1, t.group(3))
        if d[0] != 'op': v = {'one': 'folded', 'constant': 'folded', 'load': 'memory', 'call': 'call'}.get(d[0], 'unknown')
        elif d[1] in ('divsd', 'divss', 'divpd', 'divps'): v = 'div'
        elif d[1] in ('mulsd', 'mulss', 'mulpd', 'mulps'):
            single = 'f' if d[1] in ('mulss', 'mulps') else ''
            before = define(body, d[4], d[2])
            if is_const(d[3]) or before[0] == 'constant': v = 'const' + single
            elif is_recip(body, d[4], d[3]) or is_recip(body, d[4], d[2]): v = 'recip' + single
            else:
                inner = has_const_factor(body, d[4], d[3]) or has_const_factor(body, d[4], d[2])
                v = ('inner-' + inner if inner else 'mul?') + single
        elif d[1] in ('cvtsi2sd', 'cvtdq2pd', 'cvtsi2ss', 'movd'): v = 'int'
        elif d[1] in ('xorps', 'xorpd'): v = 'folded'
        else: v = 'other:' + d[1]
        for tag in tags: found[tag].append((v, func))
res = []
tot = collections.Counter()
for r in sites:
    f = found.get(r['tag'], []) if r['tag'] else []
    kinds = collections.Counter(v for v, _ in f)
    r2 = dict(r); r2['verdicts'] = dict(kinds); r2['funcs'] = sorted({fn for _, fn in f})[:6]
    res.append(r2)
    if not r['tag']: tot['not watched'] += 1
    elif not kinds: tot['no code (folded or never used)'] += 1
    elif len(kinds) == 1: tot[next(iter(kinds))] += 1
    else: tot['mixed: ' + '+'.join(sorted(kinds))] += 1
json.dump(res, open(out, 'w'), indent=0)
for k, v in tot.most_common(): print(f'{v:5d}  {k}')
