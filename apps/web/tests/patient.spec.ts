import { expect,test } from '@playwright/test';

test('register, find and correct a synthetic patient, then review a shared mobile',async({page})=>{
  const password=process.env.LAB_TEST_PASSWORD;
  if(!password) throw new Error('Seed the isolated browser project');
  await page.goto('/login');
  await page.getByLabel('Username').fill('browser-test');
  await page.getByLabel('Password',{exact:true}).fill(password);
  await page.getByRole('button',{name:'Sign in'}).click();
  await page.getByRole('combobox',{name:'Branch',exact:true}).selectOption({label:'Test branch 2'});
  await page.getByText('Open workspace').click();
  const click=async(name:string)=>page.getByRole('button',{name,exact:true}).click();
  await click('Patients');
  await click('Referring doctors');
  const suffix=Date.now().toString().slice(-9);
  const name='Synthetic '+suffix;
  await page.getByLabel('Doctor name').fill('Referral '+suffix);
  await click('Add doctor');
  await expect(page.getByText('Doctor registered')).toBeVisible();
  async function enter(fullName:string){
    await click('Register patient');
    await page.getByLabel('Full name').fill(fullName);
    await page.getByLabel('Birth date').fill('2000-03-01');
    await click('+ Add contact');
    await page.getByLabel('Contact value').fill('55'+suffix);
    await click('Save patient');
  }
  await enter(name);
  await expect(page.getByRole('heading',{name:new RegExp(name)})).toBeVisible();
  await click('Patient directory');
  await page.getByLabel('Find a patient').fill(name);
  await click('Search');
  await page.getByRole('button',{name:new RegExp(name)}).click();
  await click('Edit profile');
  await page.getByLabel('Full name').fill(name+' corrected');
  await click('Save patient');
  await expect(page.getByRole('heading',{name:/corrected/})).toBeVisible();
  await enter('Sibling '+suffix);
  await expect(page.getByRole('main').getByRole('alert')).toContainText('Possible duplicate');
  await page.getByLabel('Reason for distinct record').fill('Verified distinct family member');
  await click('Confirm distinct record');
  await expect(page.getByRole('heading',{name:/Sibling/})).toBeVisible();
});
