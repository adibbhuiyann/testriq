#!/usr/bin/env python3
"""Builds web/web.css from web/web.src.css: every selector is scoped to :root.tq-web,
so the website look only applies when the loader has switched it on."""
import re, sys, pathlib
src, out = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])
css = src.read_text()
def split_top(sel):
    parts, depth, cur = [], 0, ''
    for ch in sel:
        if ch in '([': depth += 1
        if ch in ')]': depth -= 1
        if ch == ',' and depth == 0: parts.append(cur); cur = ''
        else: cur += ch
    parts.append(cur); return [p.strip() for p in parts if p.strip()]
def scope(sel):
    if sel.startswith(':root'): return ':root.tq-web' + sel[5:]
    if sel.startswith('html'): return ':root.tq-web' + sel[4:]
    if sel.startswith('[data-theme'): return ':root.tq-web' + sel
    if sel.startswith('@'): return sel
    return ':root.tq-web ' + sel
out_lines, i = [], 0
# walk the text, prefixing selectors of style rules (also inside @media/@supports), leaving @keyframes alone
res, buf, stack = [], '', []
j = 0
while j < len(css):
    ch = css[j]
    if css.startswith('/*', j):
        k = css.index('*/', j) + 2; res.append(buf + css[j:k]); buf = ''; j = k; continue
    if ch == '{':
        head = buf.strip()
        if head.startswith('@'):
            stack.append('kf' if 'keyframes' in head else 'at')
            res.append(buf + '{')
        elif stack and stack[-1] == 'kf':
            stack.append('kfstep'); res.append(buf + '{')
        else:
            lead = buf[:len(buf) - len(buf.lstrip())]
            res.append(lead + ', '.join(scope(s) for s in split_top(head)) + ' {'); stack.append('rule')
        buf = ''; j += 1; continue
    if ch == '}':
        res.append(buf + '}'); buf = ''
        if stack: stack.pop()
        j += 1; continue
    buf += ch; j += 1
res.append(buf)
out.write_text(''.join(res) + '\n/* Built from web.src.css by scoping every rule to :root.tq-web. Edit the source, not this file. */\n')
print('wrote', out, len(out.read_text()))
