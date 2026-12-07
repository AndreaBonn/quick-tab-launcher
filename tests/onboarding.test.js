import { describe, it, expect } from "vitest";

const {
  GUIDE_MAX_OPENS,
  GUIDE_INITIAL_STATE,
  shouldShowGuide,
  registerGuideOpen,
  dismissGuide,
} = require("../src/onboarding.js");

describe("shouldShowGuide", () => {
  it("shows on a first run", () => {
    expect(shouldShowGuide({ opens: 0, dismissed: false })).toBe(true);
  });

  it("is still shown at the 10th opening, inclusive", () => {
    expect(GUIDE_MAX_OPENS).toBe(10);
    expect(shouldShowGuide({ opens: 10, dismissed: false })).toBe(true);
  });

  it("is hidden from the 11th opening on", () => {
    expect(shouldShowGuide({ opens: 11, dismissed: false })).toBe(false);
    expect(shouldShowGuide({ opens: 50, dismissed: false })).toBe(false);
  });

  it("is never shown once dismissed, even on the first opening", () => {
    expect(shouldShowGuide({ opens: 0, dismissed: true })).toBe(false);
    expect(shouldShowGuide({ opens: 10, dismissed: true })).toBe(false);
  });
});

describe("guide state transitions", () => {
  it("counts an opening without mutating the previous state", () => {
    const before = { opens: 3, dismissed: false };
    expect(registerGuideOpen(before)).toEqual({ opens: 4, dismissed: false });
    expect(before).toEqual({ opens: 3, dismissed: false });
  });

  it("dismisses keeping the count, without mutating the previous state", () => {
    const before = { opens: 3, dismissed: false };
    expect(dismissGuide(before)).toEqual({ opens: 3, dismissed: true });
    expect(before).toEqual({ opens: 3, dismissed: false });
  });

  it("shows the guide for exactly ten openings (registered before the check, as launcher.js does)", () => {
    let state = GUIDE_INITIAL_STATE;
    let shown = 0;
    for (let open = 0; open < 15; open++) {
      state = registerGuideOpen(state);
      if (shouldShowGuide(state)) shown++;
    }
    expect(shown).toBe(10);
    expect(GUIDE_INITIAL_STATE).toEqual({ opens: 0, dismissed: false });
  });
});
