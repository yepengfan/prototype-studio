import SwiftUI

struct CalendarSource: Identifiable, Hashable {
    let id: String
    let name: String
    let color: Color
    let group: String
}

struct Event: Identifiable, Hashable {
    let id: String
    var title: String
    var source: String
    /// Day of October 2026.
    var day: Int
    var start: Double
    var hours: Double
    var place = ""
    var notes = ""

    var time: String { "\(Self.clock(start)) - \(Self.clock(start + hours))" }

    static func clock(_ hour: Double) -> String {
        String(format: "%d:%02d", Int(hour), Int((hour - hour.rounded(.down)) * 60))
    }
}

enum Layout: String, CaseIterable { case month = "Month", week = "Week" }

/// Everything the windows share. All dates are fixed: today is Wednesday, October 14, 2026.
@Observable
final class Planner {
    static let shared = Planner()
    static let today = 14

    let sources = [
        CalendarSource(id: "work", name: "Work", color: .blue, group: "My calendars"),
        CalendarSource(id: "home", name: "Home", color: .green, group: "My calendars"),
        CalendarSource(id: "garden", name: "Garden club", color: .orange, group: "Shared"),
        CalendarSource(id: "choir", name: "Choir", color: .purple, group: "Shared"),
    ]
    var visible: Set<String> = Prototype.state == "empty" ? [] : ["work", "home", "garden", "choir"]
    var layout = Layout.month
    var selected: Event.ID?
    var inspecting = false
    var search = ""
    var weekStartsMonday = true
    var showsWeekends = true

    var events = [
        Event(id: "plan", title: "Quarter planning", source: "work", day: 1, start: 10, hours: 2, place: "Room Birch"),
        Event(id: "seeds", title: "Seed swap", source: "garden", day: 3, start: 11, hours: 2, place: "Town hall"),
        Event(id: "review", title: "Design review", source: "work", day: 6, start: 14, hours: 1, place: "Room Oak"),
        Event(id: "choir1", title: "Rehearsal", source: "choir", day: 7, start: 19, hours: 2, place: "School hall"),
        Event(id: "dentist", title: "Dentist", source: "home", day: 9, start: 8.5, hours: 0.5, place: "Mill Street 4"),
        Event(id: "roadmap", title: "Roadmap", source: "work", day: 13, start: 9.5, hours: 1.5, place: "Room Birch"),
        Event(id: "lunch", title: "Lunch with Noor", source: "home", day: 14, start: 12, hours: 1, place: "Cafe Linde"),
        Event(id: "choir2", title: "Rehearsal", source: "choir", day: 14, start: 19, hours: 2, place: "School hall"),
        Event(id: "interview", title: "Interviews", source: "work", day: 15, start: 13, hours: 3, place: "Room Oak", notes: "Two candidates, one hour each. Leave time for notes in between."),
        Event(id: "compost", title: "Compost day", source: "garden", day: 17, start: 10, hours: 3, place: "Allotment 12"),
        Event(id: "demo", title: "Team demo", source: "work", day: 20, start: 15, hours: 1, place: "Room Birch"),
        Event(id: "train", title: "Train to Lakeside", source: "home", day: 23, start: 16.5, hours: 2),
        Event(id: "hike", title: "Autumn hike", source: "home", day: 24, start: 9, hours: 6, place: "Lakeside"),
        Event(id: "concert", title: "Concert", source: "choir", day: 30, start: 18, hours: 3, place: "St. Anne"),
    ]

    var shown: [Event] {
        events.filter { visible.contains($0.source) && (search.isEmpty || $0.title.localizedCaseInsensitiveContains(search)) }
    }

    func events(on day: Int) -> [Event] { shown.filter { $0.day == day }.sorted { $0.start < $1.start } }
    func source(_ id: String) -> CalendarSource { sources.first { $0.id == id } ?? sources[0] }
    func open(_ id: Event.ID) { selected = id; inspecting = true }

    func move(_ id: Event.ID, days: Int) {
        if let at = events.firstIndex(where: { $0.id == id }) { events[at].day += days }
    }

    func move(_ id: Event.ID, to start: Date) {
        guard let at = events.firstIndex(where: { $0.id == id }) else { return }
        let time = Calendar.current.dateComponents([.day, .hour, .minute], from: start)
        events[at].day = time.day ?? events[at].day
        events[at].start = Double(time.hour ?? 0) + Double(time.minute ?? 0) / 60
    }

    static func date(_ day: Int, _ hour: Double = 0) -> Date {
        Calendar.current.date(from: DateComponents(year: 2026, month: 10, day: day, hour: Int(hour), minute: Int((hour - hour.rounded(.down)) * 60))) ?? .distantPast
    }
}
