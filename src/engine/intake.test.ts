import { describe, expect, test } from 'vitest';
import catalogFile from '../../data/uiu/catalog.json';
import { batchRange, curriculumForIntake, findDepartment, intakeForEmail, isStudentEmail, isUiuEmail, programmeForEmail, type Catalog } from './catalog';
import { intakeForTerm, intakeName, intakeOptions, termsSince } from './profile';

const catalog = catalogFile as unknown as Catalog;

describe('intake batches', () => {
  test('names and term numbers: trimesters three a year, B.Pharm semesters Spring and Fall', () => {
    expect(intakeName('241')).toBe('Spring 2024');
    expect(termsSince('263', '263', false)).toBe(1);
    expect(termsSince('241', '263', false)).toBe(9);
    expect(termsSince('201', '263', false)).toBe(21);
    expect(termsSince('261', '263', true)).toBe(2);
    expect(termsSince('233', '263', true)).toBe(7);
    expect(intakeForTerm('263', 9, false)).toBe('241');
    expect(intakeForTerm('263', 2, true)).toBe('261');
  });
  test('the intakes on offer go back as far as the programme allows, newest first', () => {
    expect(intakeOptions('263', false, 4)).toEqual(['263', '262', '261', '253']);
    expect(intakeOptions('263', true, 4)).toEqual(['263', '261', '253', '251']);
  });
});

describe('curriculum batches by intake', () => {
  test('batch names give their intake ranges', () => {
    expect(batchRange('Spring 2023 onwards', '263')).toEqual([69, 80]);
    expect(batchRange('Spring 2021-Fall 2022', '263')).toEqual([63, 68]);
    expect(batchRange('Batch 211–223 (amended 231)', '263')).toEqual([63, 68]);
    expect(batchRange('Batch 183 onward (Fall 2018, amended 211)', '263')).toEqual([56, 62]);
    expect(batchRange('Current curriculum', '263')).toBeUndefined();
  });
  test('an intake picks its batch; undated batches catch the rest', () => {
    const cse = findDepartment(catalog, 'cse')!;
    expect(curriculumForIntake(cse, '263', '263')).toBe('summer-2026-onwards');
    expect(curriculumForIntake(cse, '241', '263')).toBe('spring-2023-to-spring-2026');
    expect(curriculumForIntake(cse, '213', '263')).toBe('spring-2021-to-fall-2022');
    const eee = findDepartment(catalog, 'eee')!;
    expect(curriculumForIntake(eee, '203', '263')).toBe('batch-183-onward-fall-2018-amended-211');
    expect(curriculumForIntake(findDepartment(catalog, 'english')!, '241', '263')).toBe('current-curriculum');
  });
  test('hidden entries (no course list, or not an intake batch) are never picked; the real ones are', () => {
    const eco = findDepartment(catalog, 'eco')!;
    const hidden = eco.curricula.filter((c) => c.hidden).map((c) => c.id);
    expect(hidden.sort()).toEqual(['course-summary-web', 'first-curriculum']);
    for (const intake of ['113', '143', '173', '203', '233', '263']) expect(hidden).not.toContain(curriculumForIntake(eco, intake, '263'));
    expect(findDepartment(catalog, 'cse')!.curricula.find((c) => c.id === 'spring-2016-to-summer-2018')!.hidden).toBe(true);
  });
});

describe('UIU email addresses', () => {
  test('UIU addresses, including programme and department subdomains', () => {
    expect(isUiuEmail('arahman241001@bscse.uiu.ac.bd')).toBe(true);
    expect(isUiuEmail('teacher@cse.uiu.ac.bd')).toBe(true);
    expect(isUiuEmail('kashem@uiu.ac.bd')).toBe(true);
    expect(isUiuEmail('someone@gmail.com')).toBe(false);
    expect(isUiuEmail('x@uiu.ac.bd.evil.com')).toBe(false);
  });
  test('only student addresses can make a new account', () => {
    expect(isStudentEmail('arahman241001@bscse.uiu.ac.bd')).toBe(true);
    expect(isStudentEmail('arahman2410001@bscse.uiu.ac.bd')).toBe(true);
    expect(isStudentEmail(' A.Rahman241001@BSCSE.uiu.ac.bd ')).toBe(true);
    expect(isStudentEmail('alif@uiu.ac.bd')).toBe(false);
    expect(isStudentEmail('alif241001@uiu.ac.bd')).toBe(false);
    expect(isStudentEmail('teacher@cse.uiu.ac.bd')).toBe(false);
    expect(isStudentEmail('arahman24@bscse.uiu.ac.bd')).toBe(false);
    expect(isStudentEmail('241001@bscse.uiu.ac.bd')).toBe(false);
    expect(isStudentEmail('arahman241001@bscse.uiu.ac.bd.evil.com')).toBe(false);
    expect(isStudentEmail('arahman241001@gmail.com')).toBe(false);
  });
  test('the programme comes from the student domain; faculty domains name none', () => {
    expect(programmeForEmail(catalog, 'arahman241001@bscse.uiu.ac.bd')).toEqual({ id: 'cse', confirmed: true });
    expect(programmeForEmail(catalog, 'x@bsds.uiu.ac.bd')).toEqual({ id: 'ds', confirmed: true });
    expect(programmeForEmail(catalog, 'k@BSCE.uiu.ac.bd')).toEqual({ id: 'ce', confirmed: true });
    expect(programmeForEmail(catalog, 'b@bseee.uiu.ac.bd')).toEqual({ id: 'eee', confirmed: true });
    expect(programmeForEmail(catalog, 'p@bpharm.uiu.ac.bd')).toEqual({ id: 'pharmacy', confirmed: true });
    expect(programmeForEmail(catalog, 'm@mds.uiu.ac.bd')).toEqual({ id: 'mds', confirmed: false });
    expect(programmeForEmail(catalog, 'teacher@cse.uiu.ac.bd')).toBeUndefined();
    expect(programmeForEmail(catalog, 'someone@gmail.com')).toBeUndefined();
  });
  test('domains that are not the degree short name', () => {
    expect(programmeForEmail(catalog, 'x@bba-ais.uiu.ac.bd')).toEqual({ id: 'bba-ais', confirmed: true });
    expect(programmeForEmail(catalog, 'x@baeng.uiu.ac.bd')).toEqual({ id: 'english', confirmed: true });
  });
  test('MBA and EMBA share a domain, so it is marked as shared', () => {
    expect(programmeForEmail(catalog, 'x2430001@mba.uiu.ac.bd')).toEqual({ id: 'mba', confirmed: true, shared: true });
  });
  test('the batch comes from the address: 7 digits on recent ones, 6 on older ones', () => {
    expect(intakeForEmail(catalog, 'xname2610001@bscse.uiu.ac.bd')).toBe('261');
    expect(intakeForEmail(catalog, 'xname222001@bba-ais.uiu.ac.bd')).toBe('222');
    expect(intakeForEmail(catalog, 'first.last2430001@bsds.uiu.ac.bd')).toBe('243');
  });
  test('no batch from teachers, other domains, an impossible term or the wrong number of digits', () => {
    expect(intakeForEmail(catalog, 'teacher2610001@cse.uiu.ac.bd')).toBeUndefined();
    expect(intakeForEmail(catalog, 'x2610001@gmail.com')).toBeUndefined();
    expect(intakeForEmail(catalog, 'x2640001@bscse.uiu.ac.bd')).toBeUndefined();
    expect(intakeForEmail(catalog, 'x26100@bscse.uiu.ac.bd')).toBeUndefined();
    expect(intakeForEmail(catalog, 'x26100012@bscse.uiu.ac.bd')).toBeUndefined();
    expect(intakeForEmail(catalog, 'noDigits@bscse.uiu.ac.bd')).toBeUndefined();
  });
});
