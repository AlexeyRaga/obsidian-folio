"""Retain Reel's actual component rules and cascade, including media conditions.
No unrelated film UI styles, global selectors or Reel namespace enter the bundle.
"""
from pathlib import Path
import re
source = Path('upstream/reel/styles.css').read_text()
source = re.sub(r'/\*.*?\*/', '', source, flags=re.S)
source = re.sub(r',\s*\.reel-settings(?=\s*\))', '', source)
allowed = set('view grid gridwrap cell cell-poster cell-caption cell-title cell-year cell-heart cell-score stars star star-bg star-fg detail detail-bar detail-head detail-poster detail-info detail-title detail-controls detail-actions detail-cols detail-main detail-side btn dim heart rating-row rating-readout'.split())
allowed.update('cell-progress progress suggest suggest-label suggest-chip suggest-icon shell side main tabs tab tab-icon tab-label side-heading side-tags side-tag side-tag-name side-tag-count side-add side-add-icon view-header view-filters view-body search-wrap search-icon search-clear search-input input suggestions suggestions-label tag chips chip filterbar filter-btn filter-btn-icon filter-count seg seg-btn layout-seg sort-btn sort-icon sort-label sort-dir summary summary-label row row-thumb row-body row-title row-meta row-facts row-people list cell-flag detail-page hero hero-poster hero-body hero-title hero-sub hero-genres hero-overview panel panel-title control field-label hint status-row meta meta-row meta-key meta-value facets facet-tabs facet-tab facet-body modal filter-sheet filter-head filter-group filter-footer log-title suggestion suggestion-thumb suggestion-body suggestion-title suggestion-meta badge preview-head preview-poster preview-body preview-title preview-overview'.split())

def selectors_of(value):
    start = depth = 0
    for i, c in enumerate(value):
        if c in '([': depth += 1
        elif c in ')]': depth -= 1
        elif c == ',' and depth == 0:
            yield value[start:i]
            start = i + 1
    yield value[start:]

def filter_rules(css):
    result = []
    pos = 0
    while pos < len(css):
        start = css.find('{', pos)
        if start < 0: break
        selector = css[pos:start].strip()
        end, depth = start + 1, 1
        while end < len(css) and depth:
            depth += (css[end] == '{') - (css[end] == '}')
            end += 1
        body = css[start+1:end-1]
        pos = end
        if selector.startswith(('@media', '@supports')):
            inner = filter_rules(body)
            if inner: result.append(selector+' {\n'+inner+'\n}')
        elif selector == 'body':
            # Variables inherited only by Jacket's view, rather than global CSS.
            result.append('.reel-view, .reel-modal {\n'+body.strip()+'\n}')
        elif not selector.startswith('@'):
            keep = []
            for item in selectors_of(selector):
                classes = re.findall(r'\.([\w-]+)', item)
                if any(c.startswith('reel-') for c in classes) and all(c[5:] in allowed if c.startswith('reel-') else c.startswith('is-') or c in {'mod-cta','static','mine','search-input-container','clickable-icon','svg-icon','theme-dark','theme-light'} for c in classes):
                    # Disallow non-Jacket parent selectors affecting the host UI.
                    keep.append(item.strip())
            if keep: result.append(',\n'.join(keep)+' {\n'+body.strip()+'\n}')
    return '\n'.join(result)
Path('styles.css').write_text('/* Adapted from Reel 0.9.69. Copyright (c) 2026 Reel contributors. MIT; see LICENSE. */\n'+filter_rules(source).replace('reel-', 'jacket-')+'\n'+Path('src/book-styles.css').read_text())
