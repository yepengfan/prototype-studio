import SwiftUI

struct Sidebar: View {
    @Environment(Planner.self) private var planner

    var body: some View {
        List {
            ForEach(["My calendars", "Shared"], id: \.self) { group in
                Section(group) {
                    ForEach(planner.sources.filter { $0.group == group }) { source in
                        Toggle(isOn: shows(source)) {
                            Label(source.name, systemImage: "calendar").foregroundStyle(source.color, .primary)
                        }
                    }
                }
            }
        }
        .navigationSplitViewColumnWidth(min: 180, ideal: 200, max: 260)
    }

    private func shows(_ source: CalendarSource) -> Binding<Bool> {
        Binding { planner.visible.contains(source.id) } set: { on in
            if on { planner.visible.insert(source.id) } else { planner.visible.remove(source.id) }
        }
    }
}
