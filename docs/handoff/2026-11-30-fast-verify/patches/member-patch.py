import sys
root=sys.argv[1]
p=root+'/scripts/verify/select.mjs'; s=open(p).read()
old="""      if (type.ids.length) { type.ids.forEach((id) => ids.add(id)); if (!seen.has(key)) via.push(`${span.name} shows ${type.ids.length} identifiers`); seen.add(key); continue; }"""
new="""      // Inside a view that shows identifiers, a change to one of its parts (a computed property or a
      // function, not `body`) reaches what that part shows and builds; anything else, the whole view.
      // Seen in a See All replay: one line in HomeView's See All button selected 22 of 30 tests.
      if (type.ids.length) {
        const part = swiftMembers(text, span).find((m) => line >= m.start && line <= m.end);
        if (part && !GENERIC_MEMBERS.has(part.name)) {
          const partText = slice(text, part);
          const own = new Set([...shown(partText), ...rendered({ text: partText })]);
          if (own.size) {
            own.forEach((id) => ids.add(id));
            if (!seen.has(`${key}:${part.name}`)) via.push(`${span.name}.${part.name} shows ${own.size} identifiers`);
            seen.add(`${key}:${part.name}`);
            continue;
          }
        }
        type.ids.forEach((id) => ids.add(id)); if (!seen.has(key)) via.push(`${span.name} shows ${type.ids.length} identifiers`); seen.add(key); continue;
      }"""
assert old in s; s=s.replace(old,new); open(p,'w').write(s)
p=root+'/src/test/verify-select.test.ts'; s=open(p).read()
a="  it('follows a helper view up to the screen that shows it', () => {"
assert a in s
s=s.replace(a,"""  it('uses only the identifiers of the changed part of a view, unless the part is its body', () => {
    const sources = { 'apps/ios/App/Views/Home.swift': `import SwiftUI

struct HomeView: View {
    var body: some View {
        VStack { continueCard; menu }
    }

    private var continueCard: some View {
        Button("See All") {}.accessibilityIdentifier("home.seeAll")
    }

    private var menu: some View {
        Button("Stats") {}.accessibilityIdentifier("home.stats")
    }
}
` };
    expect([...impactedIds(sources, [{ file: 'apps/ios/App/Views/Home.swift', lines: [9] }]).ids]).toEqual(['home.seeAll']);
    expect([...impactedIds(sources, [{ file: 'apps/ios/App/Views/Home.swift', lines: [5] }]).ids].sort()).toEqual(['home.seeAll', 'home.stats']);
  });

"""+a,1)
open(p,'w').write(s)
print('patched')
