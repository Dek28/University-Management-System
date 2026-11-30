import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { vi } from 'vitest';
import StudentForm, { toFormValues, toPayload } from '../modules/students/StudentForm';

vi.mock('../services/universityService', () => ({
  lookupService: {
    list: vi.fn(async (type) => ({ data: { district: ['Huriwa', 'Hodan'], nationality: ['Somali'], modeOfStudy: ['Full time'], languageOfInstruction: ['English'], classYear: ['Foundation Year'], sourceOfInformation: ['Facebook'], certificateType: ['Secondary Certificate'], guardianRelationship: ['Father'] }[type]?.map((label) => ({ label })) || [] })),
  },
  academicService: { list: vi.fn(async (slug) => ({ data: slug === 'faculties' ? [{ _id: 'f1', name: 'Faculty of Health Science' }] : [] })) },
}));

const renderForm = (props = {}) => render(<MemoryRouter><StudentForm onSubmit={vi.fn()} onCancel={vi.fn()} {...props} /></MemoryRouter>);

describe('admission wizard', () => {
  it('shows the five admission steps and starts on Personal Info', () => {
    renderForm();
    ['Personal Info', 'Contact Info', 'Admission Info', 'Academic Info', 'Documents & Review'].forEach((s) => expect(screen.getAllByText(s).length).toBeGreaterThan(0));
    expect(screen.getByLabelText(/Student Name/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Mother's Name/)).toBeInTheDocument();
  });

  it('does not advance until the required personal fields are valid, and reports each missing field', async () => {
    const user = userEvent.setup();
    renderForm();
    await user.click(screen.getByRole('button', { name: /Next Step/ }));
    expect(await screen.findByText('Student name is required')).toBeInTheDocument();
    expect(screen.getByText("Mother's name is required")).toBeInTheDocument();
    expect(screen.getByText('Sex is required')).toBeInTheDocument();
    expect(screen.getByLabelText(/Student Name/)).toHaveAttribute('aria-invalid', 'true');
    expect(screen.queryByLabelText(/Student Phone Number/)).not.toBeInTheDocument();
  });

  it('moves through steps once valid and validates phone numbers on the contact step', async () => {
    const user = userEvent.setup();
    renderForm();
    await user.type(screen.getByLabelText(/Student Name/), 'Amina Test Student');
    await user.type(screen.getByLabelText(/Mother's Name/), 'Fadumo Test Mother');
    await user.selectOptions(screen.getByLabelText(/^Sex/), 'Female');
    await waitFor(() => expect(screen.getByLabelText(/District Address/).querySelectorAll('option').length).toBeGreaterThan(1));
    await user.selectOptions(screen.getByLabelText(/District Address/), 'Huriwa');
    await user.click(screen.getByRole('button', { name: /Next Step/ }));
    expect(await screen.findByLabelText(/Student Phone Number/)).toBeInTheDocument();
    await user.type(screen.getByLabelText(/Student Phone Number/), 'abc');
    await user.click(screen.getByRole('button', { name: /Next Step/ }));
    expect(await screen.findByText('Enter a valid phone number')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByLabelText(/Student Name/)).toHaveValue('Amina Test Student');
  });

  it('student ID is permanent when editing', () => {
    renderForm({ student: { studentId: 'STU20260001', status: 'Active', fullName: 'Existing Student', motherName: 'Mother Name', sex: 'Female', nationality: 'Somali', address: { district: 'Huriwa' }, admission: { enrollmentDate: '2026-09-05' }, classYear: 'Foundation Year', modeOfStudy: 'Full time', languageOfInstruction: 'English', __v: 3 } });
    expect(screen.getByLabelText(/Student ID Number/)).toBeDisabled();
    expect(screen.getByLabelText(/Student ID Number/)).toHaveValue('STU20260001');
  });
});

describe('form mapping', () => {
  it('maps form values to the API payload without status/ID on edit and splits guardian phones', () => {
    const values = { ...toFormValues(null), fullName: ' Amina Test ', motherName: 'Mother Test', sex: 'Female', dateOfBirth: '2006-01-02', district: 'Huriwa', guardianName: '', guardianRelationship: 'Father', guardianPhones: '0615000000, 0616000000', faculty: 'f', department: 'd', program: 'p', degree: 'g', academicYear: 'y', semester: 's', classYear: 'Foundation Year', studentId: 'stu20260005' };
    const created = toPayload(values, { editing: false });
    expect(created.studentId).toBe('STU20260005');
    expect(created.status).toBe('Applicant');
    expect(created.fullName).toBe('Amina Test');
    expect(created.guardians[0].phones).toEqual(['0615000000', '0616000000']);
    expect(created.address).toEqual({ district: 'Huriwa', street: undefined });
    const edited = toPayload(values, { editing: true });
    expect(edited.studentId).toBeUndefined();
    expect(edited.status).toBeUndefined();
  });
});
