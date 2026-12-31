import XCTest

@MainActor
func walk(_ walk: Walk) throws {
    try walk.page("shelf")
    let hour = try walk.distance(from: "9:00", to: "10:00").height
    try walk.drag("Varnish", by: CGSize(width: 0, height: hour * 0.75))
    try walk.see("Varnish, 10:45")
    try walk.state("shelf", "later")
    // Something may be dropped onto something else, after the long press iOS asks for.
    try walk.drag("Label", to: "Box", hold: 0.8)
    try walk.see("Stored 1")
    // The upper half of the last row: in front of it.
    try walk.drag("Plane", to: "Mallet", hold: 0.8)
    try walk.gone("Order: Plane Chisel Mallet")
}
