import { describe, expect, it } from 'vitest';
import { hangarLayout } from '../screens/hangar/Hangar';

describe('hangarLayout (IMPLEMENTATION §G "Layout")', () => {
  it('wide on the iPad and the desktop; compact on the iPhone in landscape', () => {
    expect(hangarLayout(1280, 800, false)).toBe('wide');
    expect(hangarLayout(1180, 820, false)).toBe('wide');
    expect(hangarLayout(956, 440, false)).toBe('compact');
    expect(hangarLayout(1280, 520, false)).toBe('compact');
    expect(hangarLayout(1280, 521, false)).toBe('wide');
  });

  it('HUD SIZE extra large makes a landscape screen compact', () => {
    expect(hangarLayout(1180, 820, true)).toBe('compact');
  });

  it('narrow at 760 px or less, or portrait, whatever the HUD size', () => {
    expect(hangarLayout(760, 500, false)).toBe('narrow');
    expect(hangarLayout(761, 500, false)).toBe('compact');
    expect(hangarLayout(820, 1180, false)).toBe('narrow');
    expect(hangarLayout(700, 600, true)).toBe('narrow');
  });
});
