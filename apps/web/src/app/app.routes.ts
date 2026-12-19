import type { Routes } from '@angular/router';

export const routes: Routes = [
  { path: '', loadComponent: () => import('./pages/overview/overview.page.js').then((m) => m.OverviewPage) },
  { path: 'patients', loadComponent: () => import('./pages/patient/patient.page.js').then((m) => m.PatientPage) },
  { path: 'patients/:monitorId', loadComponent: () => import('./pages/patient/patient.page.js').then((m) => m.PatientPage) },
  { path: 'alarmes', loadComponent: () => import('./pages/alarms/alarms.page.js').then((m) => m.AlarmsPage) },
  { path: '**', redirectTo: '' },
];
