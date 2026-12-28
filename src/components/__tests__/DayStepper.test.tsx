import { render, screen, userEvent } from '@testing-library/react-native';
import { useState } from 'react';

import { initI18n } from '@/i18n';
import { ThemeProvider } from '@/theme';

import { DayStepper } from '../DayStepper';

const TODAY = '2026-12-28';
const changed = jest.fn();

function Picker({ from }: { from: string }) {
  const [day, setDay] = useState(from);
  return (
    <DayStepper
      day={day}
      onChange={(next) => {
        changed(next);
        setDay(next);
      }}
      today={TODAY}
    />
  );
}

async function show(from = TODAY, language: 'en' | 'uk' = 'en') {
  initI18n(language);
  await render(
    <ThemeProvider initialThemeId="camp">
      <Picker from={from} />
    </ThemeProvider>,
  );
  return userEvent.setup();
}

const button = (name: string | RegExp) => screen.getByRole('button', { name });

beforeEach(() => {
  changed.mockClear();
});

describe('DayStepper', () => {
  it('steps a day back and forward, and not past today', async () => {
    const user = await show();
    expect(button('Next day')).toBeDisabled();

    await user.press(button('Previous day'));
    expect(changed).toHaveBeenLastCalledWith('2026-12-27');
    expect(button('Yesterday')).toBeOnTheScreen();

    await user.press(button('Next day'));
    expect(changed).toHaveBeenLastCalledWith(TODAY);
  });

  it('opens a calendar on the month of the day and picks a day far back in a few presses', async () => {
    const user = await show();
    expect(screen.queryByRole('button', { name: 'Previous month' })).not.toBeOnTheScreen();

    await user.press(button('Today'));
    expect(button('28 December 2026')).toBeSelected();
    for (const name of ['Previous year', 'Previous year', 'Previous year', 'Previous month', 'Previous month']) {
      await user.press(button(name));
    }
    expect(screen.getByText('October')).toBeOnTheScreen();
    expect(screen.getByText('2023')).toBeOnTheScreen();
    await user.press(button('21 October 2023'));

    expect(changed.mock.calls).toEqual([['2023-10-21']]);
    // The calendar closes, and the label names the day.
    expect(button('21 October 2023')).toBeCollapsed();
    expect(screen.queryByRole('button', { name: 'Previous month' })).not.toBeOnTheScreen();
  });

  it('turns the page when the arrows take the day into another month', async () => {
    const user = await show('2026-12-01');

    await user.press(button('1 December'));
    await user.press(button('Previous day'));

    expect(screen.getByText('November')).toBeOnTheScreen();
    expect(button('30 November 2026')).toBeSelected();
  });

  it('does not offer days, months or years that have not come', async () => {
    const user = await show('2025-12-31');
    await user.press(button('31 December 2025'));

    await user.press(button('Next year'));
    expect(screen.getByText('2026')).toBeOnTheScreen();
    expect(button('29 December 2026')).toBeDisabled();
    expect(button('28 December 2026')).toBeEnabled();
    expect(button('Next month')).toBeDisabled();
    expect(button('Next year')).toBeDisabled();
  });

  it('stops at this month when a year ahead would be past it', async () => {
    initI18n('en');
    await render(
      <ThemeProvider initialThemeId="camp">
        <DayStepper day="2025-11-05" onChange={changed} today="2026-03-10" />
      </ThemeProvider>,
    );
    const user = userEvent.setup();

    await user.press(button('5 November 2025'));
    await user.press(button('Next year'));

    expect(screen.getByText('March')).toBeOnTheScreen();
    expect(screen.getByText('2026')).toBeOnTheScreen();
  });

  it('closes again without changing anything', async () => {
    const user = await show();

    await user.press(button('Today'));
    expect(button('Today')).toBeExpanded();
    await user.press(button('Today'));

    expect(screen.queryByRole('button', { name: 'Previous month' })).not.toBeOnTheScreen();
    expect(changed).not.toHaveBeenCalled();
  });

  it('speaks Ukrainian: the month on its own in the nominative, with a day in the genitive', async () => {
    const user = await show(TODAY, 'uk');

    await user.press(button('Сьогодні'));

    expect(screen.getByText('Грудень')).toBeOnTheScreen();
    expect(button('28 грудня 2026')).toBeSelected();
    expect(screen.getByText('Пн', { includeHiddenElements: true })).toBeTruthy();
  });
});
