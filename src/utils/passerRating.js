/** NCAA passer efficiency, the scale College Football shows: uncapped, and it can go below zero. */
export function passerRating(cmp, att, yds, td, int) {
  if (!(att > 0)) return 0
  return (8.4 * yds + 330 * td + 100 * cmp - 200 * int) / att
}
