import SwiftUI

/// The main window: the calendars on the left, the month or the week, and the open event on the right.
struct Flow: View {
    @State private var planner = Planner.shared
    @State private var adding = false
    @State private var jumping = false

    var body: some View {
        NavigationSplitView {
            Sidebar()
        } detail: {
            Group {
                if planner.visible.isEmpty {
                    ContentUnavailableView("No calendars shown", systemImage: "calendar", description: Text("Choose a calendar in the sidebar to see its events."))
                        .prototypePage("month")
                } else {
                    switch planner.layout {
                    case .month: MonthPage()
                    case .week: WeekPage()
                    }
                }
            }
            .navigationTitle("October 2026")
            .navigationSubtitle("\(planner.shown.count) events")
            .toolbar { tools }
            .inspector(isPresented: $planner.inspecting) {
                EventInspector().inspectorColumnWidth(min: 220, ideal: 250, max: 320)
            }
        }
        .searchable(text: $planner.search, placement: .sidebar, prompt: "Search events")
        .sheet(isPresented: $adding) { EditorSheet() }
        .environment(planner)
    }

    @ToolbarContentBuilder private var tools: some ToolbarContent {
        ToolbarItem(placement: .navigation) {
            Button("Go to date", systemImage: "calendar.badge.clock") { jumping = true }
                .popover(isPresented: $jumping, arrowEdge: .bottom) { JumpPopover() }
        }
        ToolbarItem(placement: .principal) {
            Picker("View", selection: $planner.layout) {
                ForEach(Layout.allCases, id: \.self) { Text($0.rawValue) }
            }
            .pickerStyle(.segmented)
        }
        ToolbarItemGroup(placement: .primaryAction) {
            OpenTotals()
            Menu("Options", systemImage: "ellipsis.circle") {
                Toggle("Show weekends", isOn: $planner.showsWeekends)
                Button("Show all calendars") { planner.visible = Set(planner.sources.map(\.id)) }
            }
            Button("Add event", systemImage: "plus") { adding = true }
                .keyboardShortcut("n")
        }
    }
}

struct OpenTotals: View {
    @Environment(\.openWindow) private var openWindow
    var body: some View { Button("Totals", systemImage: "chart.bar") { openWindow(id: "totals") } }
}
