import XCTest

@MainActor
func walk(_ walk: Walk) throws {
    try walk.page("shelf")
    // Dragging takes long and looks the same in every look.
    if walk.look != "light" { return }
    let hour = try walk.distance(from: "9:00", to: "10:00").height
    try walk.drag("Varnish", by: CGSize(width: 0, height: hour * 0.75))
    try walk.see("Varnish, 10:45")
    try walk.state("shelf", "later")
    try walk.drag("Brush", by: CGSize(width: -60, height: 0))
    // Something may be dropped onto something else, after the long press iOS asks for. This one is too short on any
    // machine, as a good one is on a busy machine, so it only works the second time.
    try walk.drag("Label", to: "Box", hold: 0.1)
    try walk.see("Stored 1")
    // The effect comes seconds later here, and must still be there only once.
    try walk.drag("Label", to: "Box", hold: 0.8)
    try walk.see("Stored 2")
    // A row of a list, to another place.
    try walk.drag("Plane", to: "Mallet", hold: 0.8)
    try walk.gone("Order: Plane Chisel Mallet")
    // A second drop would have landed by now.
    Thread.sleep(forTimeInterval: 6)
    try walk.see("Stored 2")
}
