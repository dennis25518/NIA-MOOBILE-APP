/**
 * Shared post typography scale across Feed, Reels, Grids, and Listing Detail.
 */
export const POST_TYPOGRAPHY = {
  feedTitle: {
    fontSize: 15,
    fontWeight: '700' as const,
    lineHeight: 21,
    letterSpacing: -0.1,
  },
  gridTitle: {
    fontSize: 13.5,
    fontWeight: '700' as const,
    lineHeight: 18,
    letterSpacing: -0.1,
  },
  detailTitle: {
    fontSize: 21,
    fontWeight: '800' as const,
    lineHeight: 27,
    letterSpacing: -0.25,
  },
  detailDescription: {
    fontSize: 14.5,
    fontWeight: '400' as const,
    lineHeight: 21,
  },
} as const;
