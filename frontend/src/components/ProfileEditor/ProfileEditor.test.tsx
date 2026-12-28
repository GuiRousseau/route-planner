import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ProfileEditor } from './ProfileEditor';

describe('ProfileEditor', () => {
  it('shows the current name and private picture', () => {
    render(<ProfileEditor name="Alex" pictureUrl="blob:private-picture" onSave={jest.fn()} />);

    expect(screen.getByRole('textbox', { name: /name/i })).toHaveValue('Alex');
    expect(screen.getByRole('img', { name: 'Profile picture' })).toHaveAttribute('src', 'blob:private-picture');
  });

  it('saves an edited name and replacement picture', async () => {
    const user = userEvent.setup();
    const onSave = jest.fn().mockResolvedValue(undefined);
    const picture = new File(['picture'], 'picture.png', { type: 'image/png' });
    render(<ProfileEditor name="Alex" pictureUrl={null} onSave={onSave} />);

    await user.clear(screen.getByRole('textbox', { name: /name/i }));
    await user.type(screen.getByRole('textbox', { name: /name/i }), 'Taylor');
    await user.upload(screen.getByLabelText('Profile picture'), picture);
    await user.click(screen.getByRole('button', { name: 'Save profile' }));

    expect(onSave).toHaveBeenCalledWith({ name: 'Taylor', picture });
  });

  it('reports a save failure without losing the edits', async () => {
    const user = userEvent.setup();
    const onSave = jest.fn().mockRejectedValue(new Error('offline'));
    render(<ProfileEditor name="Alex" pictureUrl={null} onSave={onSave} />);

    await user.clear(screen.getByRole('textbox', { name: /name/i }));
    await user.type(screen.getByRole('textbox', { name: /name/i }), 'Taylor');
    await user.click(screen.getByRole('button', { name: 'Save profile' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not save your profile');
    expect(screen.getByRole('textbox', { name: /name/i })).toHaveValue('Taylor');
  });
});
