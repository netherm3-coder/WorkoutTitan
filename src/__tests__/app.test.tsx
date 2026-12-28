import AsyncStorage from '@react-native-async-storage/async-storage';
import { fireEvent, userEvent } from '@testing-library/react-native';
import { getLocales } from 'expo-localization';
import { renderRouter, screen } from 'expo-router/testing-library';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Linking, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';

jest.mock('expo-localization', () => ({ getLocales: jest.fn() }));

/** Only the two fields the app reads; the real locale object has a dozen more. */
const deviceLocale = (languageCode: string, regionCode: string) => {
  const locales = [{ languageCode, regionCode }] as unknown as ReturnType<typeof getLocales>;
  jest.mocked(getLocales).mockReturnValue(locales);
};

/** Renders the real routes from `src/app`, the way the app starts on a phone. */
const startApp = (initialUrl = '/') => renderRouter('src/app', { initialUrl });

const tab = (name: string) => screen.getByRole('tab', { name });
const option = (name: string | RegExp) => screen.getByRole('radio', { name });

beforeEach(async () => {
  await AsyncStorage.clear();
  deviceLocale('en', 'US');
});

describe('first launch', () => {
  it('opens Home in English on an English phone', async () => {
    const app = await startApp();

    expect(await screen.findByRole('header', { name: 'Room of Records' })).toBeOnTheScreen();
    expect(screen.getByText('No records yet')).toBeOnTheScreen();
    expect(screen.getByRole('image', { name: 'A knight resting by the campfire at camp' })).toBeOnTheScreen();
    expect(app.getPathname()).toBe('/');
  });

  it('opens Home in Ukrainian on a Ukrainian phone', async () => {
    deviceLocale('uk', 'UA');
    await startApp();

    expect(await screen.findByRole('header', { name: 'Кімната рекордів' })).toBeOnTheScreen();
    expect(screen.getByText('Рекордів ще немає')).toBeOnTheScreen();
  });
});

describe('tabs', () => {
  it('lists the five sections and marks the open one', async () => {
    await startApp();
    await screen.findByRole('header', { name: 'Room of Records' });

    expect(screen.getAllByRole('tab').map((item) => item.props.accessibilityLabel)).toEqual([
      'Home',
      'Workouts',
      'Body',
      'Awards',
      'Settings',
    ]);
    expect(tab('Home')).toBeSelected();
    expect(tab('Settings')).not.toBeSelected();
  });

  it.each([
    ['Workouts', '/workouts', 'The log is empty'],
    ['Body', '/body', 'No measurements yet.'],
    ['Awards', '/achievements', 'Points: 0 of 2170'],
    ['Settings', '/settings', 'Language'],
  ])('opens %s', async (name, pathname, content) => {
    const user = userEvent.setup();
    const app = await startApp();
    await screen.findByRole('header', { name: 'Room of Records' });

    await user.press(tab(name));

    expect(await screen.findByText(content)).toBeOnTheScreen();
    expect(app.getPathname()).toBe(pathname);
    expect(tab(name)).toBeSelected();
  });
});

describe('two quick presses', () => {
  it('open a screen once', async () => {
    const user = userEvent.setup();
    const app = await startApp();
    await screen.findByRole('header', { name: 'Room of Records' });

    const button = screen.getByRole('button', { name: 'Log a result' });
    await fireEvent.press(button);
    await fireEvent.press(button);
    expect(app.getPathname()).toBe('/entry/new');

    await user.press(screen.getByRole('button', { name: 'Back' }));
    expect(app.getPathname()).toBe('/');
  });
});

describe('the width of a tab', () => {
  // On Android React Native keeps the width a view starts from when its style begins to set one,
  // which `flex` does. The tab that was open before then stays as wide as its name.
  it('starts from its content whether the tab is open or not', async () => {
    const user = userEvent.setup();
    await startApp();
    await screen.findByRole('header', { name: 'Room of Records' });
    await user.press(tab('Workouts'));

    for (const item of screen.getAllByRole('tab')) {
      const style = StyleSheet.flatten(item.props.style as StyleProp<ViewStyle>);
      expect(style).toHaveProperty('flexDirection', 'row');
      for (const width of ['flex', 'flexBasis', 'width']) expect(style).not.toHaveProperty(width);
    }
  });
});

describe('language', () => {
  it('switches every string at once and is remembered', async () => {
    const user = userEvent.setup();
    await startApp('/settings');
    expect(await screen.findByRole('header', { name: 'Settings' })).toBeOnTheScreen();
    expect(option('English')).toBeChecked();

    await user.press(option('Українська'));

    expect(await screen.findByRole('header', { name: 'Налаштування' })).toBeOnTheScreen();
    expect(option('Українська')).toBeChecked();
    expect(option('English')).not.toBeChecked();
    // The tab bar is translated too, not only the open screen.
    expect(tab('Головна')).toBeOnTheScreen();
    expect(await AsyncStorage.getItem('record.settings.language')).toBe('uk');
  });

  it('starts in the saved language, whatever the phone is set to', async () => {
    await AsyncStorage.setItem('record.settings.language', 'uk');
    await startApp('/settings');

    expect(await screen.findByRole('header', { name: 'Налаштування' })).toBeOnTheScreen();
  });
});

describe('skins', () => {
  it('starts with the camp skin', async () => {
    await startApp('/settings');
    await screen.findByRole('header', { name: 'Settings' });

    expect(option(/^Camp/)).toBeChecked();
    expect(option(/^Night/)).not.toBeChecked();
    expect(option(/^Day/)).not.toBeChecked();
  });

  it('switches skin at once and is remembered', async () => {
    const user = userEvent.setup();
    await startApp('/settings');
    const title = await screen.findByRole('header', { name: 'Settings' });
    expect(title).toHaveStyle({ fontFamily: 'ShantellSans_700Bold', color: '#fff7f2' });

    await user.press(option(/^Day/));

    expect(option(/^Day/)).toBeChecked();
    expect(option(/^Camp/)).not.toBeChecked();
    expect(screen.getByRole('header', { name: 'Settings' })).toHaveStyle({
      fontFamily: 'Nunito_800ExtraBold',
      color: '#0f172a',
    });
    expect(await AsyncStorage.getItem('record.settings.themeId')).toBe('day');
  });

  it('starts with the saved skin', async () => {
    await AsyncStorage.setItem('record.settings.themeId', 'night');
    await startApp('/settings');
    await screen.findByRole('header', { name: 'Settings' });

    expect(option(/^Night/)).toBeChecked();
  });
});

describe('support screen', () => {
  it('opens from Settings and goes back', async () => {
    const user = userEvent.setup();
    const app = await startApp('/settings');
    await screen.findByRole('header', { name: 'Settings' });

    await user.press(screen.getByRole('link', { name: 'Support the author' }));

    expect(await screen.findByText(/Record is free and has no ads/)).toBeOnTheScreen();
    expect(app.getPathname()).toBe('/support');

    await user.press(screen.getByRole('button', { name: 'Back' }));

    expect(app.getPathname()).toBe('/settings');
  });
});

describe('privacy policy', () => {
  it('opens in the browser from Settings, at the address Play Console is given', async () => {
    const user = userEvent.setup();
    await startApp('/settings');
    await screen.findByRole('header', { name: 'Settings' });

    await user.press(screen.getByRole('link', { name: 'Privacy policy' }));

    expect(Linking.openURL).toHaveBeenCalledWith('https://netherm3-coder.github.io/WorkoutTitan/privacy/');
  });

  it('is published from the repository, in both languages', () => {
    const page = readFileSync(join(__dirname, '..', '..', 'docs', 'privacy', 'index.html'), 'utf8');
    expect(page).toContain('<section id="uk" lang="uk">');
    expect(page).toContain('<section id="en" lang="en">');
    // GitHub Pages serves docs/ as it is only with Jekyll switched off.
    expect(existsSync(join(__dirname, '..', '..', 'docs', '.nojekyll'))).toBe(true);
  });
});

describe('unknown link', () => {
  it('explains and offers the way home', async () => {
    const user = userEvent.setup();
    const app = await startApp('/no-such-screen');

    expect(await screen.findByRole('header', { name: 'This screen does not exist' })).toBeOnTheScreen();

    await user.press(screen.getByRole('button', { name: 'Go to Home' }));

    expect(await screen.findByRole('header', { name: 'Room of Records' })).toBeOnTheScreen();
    expect(app.getPathname()).toBe('/');
  });
});
