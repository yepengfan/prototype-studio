import XCTest

/// Nothing there can be dragged, with a longer hold neither.
@MainActor
func walk(_ walk: Walk) throws {
    try walk.page("shelf")
    try walk.drag("Nothing stored", by: CGSize(width: 0, height: 60), hold: 0.6)
}
