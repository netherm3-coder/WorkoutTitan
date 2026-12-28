import { render, screen } from '@testing-library/react-native';
import { StyleSheet, Text, useWindowDimensions } from 'react-native';

import { FieldRow } from '../FieldRow';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: jest.fn() }));

const typeSize = (fontScale: number) => jest.mocked(useWindowDimensions).mockReturnValue({ width: 360, height: 740, scale: 3, fontScale });

async function show() {
  await render(
    <FieldRow accessibilityLabel="Time" columns={3} testID="row">
      <Text>Minutes</Text>
      <Text>Seconds</Text>
    </FieldRow>,
  );
  return screen.getByTestId('row');
}

describe('FieldRow', () => {
  it('puts fields side by side in columns of one width', async () => {
    typeSize(1.3);
    const row = await show();

    expect(StyleSheet.flatten(row.props.style)).toMatchObject({ flexDirection: 'row' });
    // Two fields and the place of the third.
    expect(row.children).toHaveLength(3);
  });

  it('puts them one under another when the phone is set to large type', async () => {
    typeSize(1.5);
    const row = await show();

    expect(StyleSheet.flatten(row.props.style)).not.toHaveProperty('flexDirection');
    expect(row.children).toHaveLength(2);
    expect(row).toHaveProp('accessibilityLabel', 'Time');
  });
});
