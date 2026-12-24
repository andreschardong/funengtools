# Finds every division in SWMM's C source and where its two operands begin and end. The other scripts here use it.
import re
NUM = re.compile(r'(0[xX][0-9a-fA-F]+|(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?)[fFlLuU]*')
IDENT = re.compile(r'[A-Za-z_]\w*')
TYPE = re.compile(r'^\s*(const\s+)?(unsigned\s+|signed\s+)?(double|float|int|long|short|char|REAL4|REAL8|INT4|DateTime|size_t)(\s+long)?[\s\*]*$')
KEYWORDS = {'return', 'if', 'while', 'for', 'switch', 'case', 'else', 'do', 'sizeof'}

def mask(text):
    """The text with comments, strings, character constants and preprocessor lines blanked, same length."""
    out = list(text); i, n = 0, len(text)
    def blank(a, b):
        for k in range(a, b):
            if out[k] not in '\r\n': out[k] = ' '
    line_start = True
    while i < n:
        c = text[i]
        if c == '\n': line_start = True; i += 1; continue
        if line_start and c in ' \t\r': i += 1; continue
        if line_start and c == '#':
            j = i
            while j < n:
                k = text.find('\n', j)
                if k < 0: k = n
                if text[j:k].rstrip('\r').endswith('\\'): j = k + 1; continue
                break
            blank(i, k); i = k; continue
        line_start = False
        if text.startswith('//', i):
            k = text.find('\n', i); k = n if k < 0 else k; blank(i, k); i = k; continue
        if text.startswith('/*', i):
            k = text.find('*/', i + 2); k = n if k < 0 else k + 2; blank(i, k); i = k; continue
        if c in '"\'':
            j = i + 1
            while j < n and text[j] != c: j += 2 if text[j] == '\\' else 1
            blank(i + 1, j); i = j + 1; continue
        i += 1
    return ''.join(out)

def close(s, i):
    pair = {'(': ')', '[': ']', '{': '}'}[s[i]]; depth = 0
    for k in range(i, len(s)):
        if s[k] == s[i]: depth += 1
        elif s[k] == pair:
            depth -= 1
            if depth == 0: return k + 1
    raise ValueError('no close')
def open_of(s, j):
    pair = {')': '(', ']': '['}[s[j]]; depth = 0
    for k in range(j, -1, -1):
        if s[k] == s[j]: depth += 1
        elif s[k] == pair:
            depth -= 1
            if depth == 0: return k
    raise ValueError('no open')
def ws(s, i):
    while s[i].isspace(): i += 1
    return i
def back(s, i):
    """Index of the last character that is not white space before index i."""
    i -= 1
    while s[i].isspace(): i -= 1
    return i

def right_end(s, i):
    i = ws(s, i)
    while True:
        if s[i] in '+-!~*&': i = ws(s, i + 1); continue
        if s[i] == '(':
            j = close(s, i)
            if TYPE.match(s[i + 1:j - 1]): i = ws(s, j); continue
        break
    if s[i] == '(': i = close(s, i)
    else:
        m = NUM.match(s, i) or IDENT.match(s, i)
        if not m: raise ValueError('right operand: ' + s[i:i + 30])
        i = m.end()
        if s[m.start()].isdigit() or s[m.start()] == '.': return i
    while True:
        j = ws(s, i)
        if s[j] in '([' : i = close(s, j)
        elif s[j] == '.' and IDENT.match(s, j + 1): i = IDENT.match(s, j + 1).end()
        elif s.startswith('->', j): i = IDENT.match(s, ws(s, j + 2)).end()
        else: return i

def primary_start(s, end):
    """Start of the operand that ends just before index end."""
    j = back(s, end); c = s[j]
    if c == ')':
        k = open_of(s, j); p = back(s, k)
        if s[p].isalnum() or s[p] == '_':
            a = p
            while s[a - 1].isalnum() or s[a - 1] == '_': a -= 1
            start = k if s[a:p + 1] in KEYWORDS and s[a:p + 1] != 'sizeof' else a
        else: start = k
    elif c == ']':
        return primary_start(s, open_of(s, j))
    elif c.isalnum() or c in '_.':
        a = j
        while True:
            while s[a - 1].isalnum() or s[a - 1] == '_': a -= 1
            tok = s[a:j + 1]
            if s[a - 1] in '+-' and s[a - 2] in 'eE' and (s[a - 3].isdigit() or s[a - 3] == '.') and re.fullmatch(r'\d+[fFlL]?', tok): a -= 2; continue
            if s[a - 1] == '.' and (tok[0].isdigit() or tok[0] in 'eE' and s[a - 2].isdigit()) : a -= 1; continue
            break
        start = a
        if s[start].isdigit() or s[start] == '.': return casts(s, start)
    else: raise ValueError('left operand: ' + s[max(0, j - 30):j + 1])
    p = back(s, start)
    if s[p] == '.': return primary_start(s, p)
    if s[p] == '>' and s[p - 1] == '-': return primary_start(s, p - 1)
    return casts(s, start)
def casts(s, start):
    while True:
        p = back(s, start)
        if s[p] == ')':
            k = open_of(s, p)
            if TYPE.match(s[k + 1:p]): start = k; continue
        return start
def left_start(s, end):
    start = primary_start(s, end)
    while True:
        p = back(s, start)
        if s[p] in '*/%':
            q = back(s, p)
            if s[q].isalnum() or s[q] in '_)].':
                start = primary_start(s, p); continue
        return start

def divisions(text):
    """Every division inside a function: dicts with the position of the slash and the extent of both operands."""
    s = mask(text); sites = []
    # function bodies: a brace in the first column that follows a closing bracket
    bodies = []
    for m in re.finditer(r'(?m)^\{', s):
        p = back(s, m.start())
        if s[p] == ')': bodies.append((m.start(), close(s, m.start())))
    def inside(i): return any(a < i < b for a, b in bodies)
    for m in re.finditer(r'/', s):
        i = m.start()
        if not inside(i): continue
        st = max(s.rfind(';', 0, i), s.rfind('{', 0, i), s.rfind('}', 0, i)) + 1
        head = s[st:i].lstrip()
        note = ''
        if re.match(r'(static|const)\b', head): note = 'constant initializer'
        try:
            if s[i + 1] == '=':
                a = primary_start(s, i)
                if s[back(s, a)] == '*' and not (s[back(s, back(s, a))].isalnum() or s[back(s, back(s, a))] in '_)]'): a = back(s, a)
                e = i + 2; depth = 0
                while True:
                    ch = s[e]
                    if ch in '([': depth += 1
                    elif ch in ')]':
                        if depth == 0: break
                        depth -= 1
                    elif ch in ';,' and depth == 0: break
                    e += 1
                while s[e - 1].isspace(): e -= 1
                sites.append(dict(pos=i, kind='/=', left=a, right=ws(s, i + 2), end=e, note=note))
            else:
                a = left_start(s, i); e = right_end(s, i + 1)
                # inside a subscript the result must stay an integer
                depth = 0; k = i
                while k > st:
                    k -= 1
                    if s[k] == ']': depth += 1
                    elif s[k] == '[':
                        if depth == 0: note = note or 'subscript'; break
                        depth -= 1
                sites.append(dict(pos=i, kind='/', left=a, right=ws(s, i + 1), end=e, note=note))
        except (ValueError, IndexError) as ex:
            sites.append(dict(pos=i, kind='?', left=i, right=i, end=i, note='not parsed: ' + str(ex)[:60]))
    for x in sites: x['line'] = text.count('\n', 0, x['pos']) + 1
    return sites
