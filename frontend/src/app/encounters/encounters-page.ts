import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { CurrencyPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatTableModule } from '@angular/material/table';
import { MatSortModule, Sort } from '@angular/material/sort';
import { MatPaginatorModule, PageEvent }
  from '@angular/material/paginator';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { ApiService } from '../api.service';
import { AuthService } from '../auth.service';
import { PatientEncounters } from './encounters';

@Component({
  selector: 'app-encounters-page',
  imports: [CurrencyPipe, FormsModule, MatTableModule, MatSortModule,
    MatPaginatorModule, MatCardModule, MatFormFieldModule, MatInputModule,
    MatSelectModule, MatButtonModule, MatIconModule, PatientEncounters],
  templateUrl: './encounters-page.html',
})
export class EncountersPage implements OnInit {
  private api = inject(ApiService);
  readonly auth = inject(AuthService);

  readonly cols = ['date', 'patient', 'type', 'physician', 'facility',
    'status', 'detail', 'actions'];

  rows = signal<any[]>([]);
  patients = signal<any[]>([]);
  types = signal<string[]>([]);
  statuses = signal<string[]>([]);
  expanded = signal<number | null>(null);

  // patient selected for the create/edit card below the list
  selectedPatientId = signal<number | null>(null);

  query = signal('');
  typeFilter = signal('');
  statusFilter = signal('');

  filtered = computed(() => {
    const q = this.query().trim().toLowerCase();
    const t = this.typeFilter();
    const s = this.statusFilter();
    return this.rows().filter((r) =>
      (!t || r.encounter_type === t)
      && (!s || r.status === s)
      && (!q || [r.patient_name, r.mrn, r.physician_name, r.facility_name,
                 r.payer_name, r.clinical_notes]
        .some((v) => String(v ?? '').toLowerCase().includes(q))));
  });

  sort = signal<Sort>({ active: '', direction: '' });
  pageIndex = signal(0);
  pageSize = signal(10);

  sorted = computed(() => {
    const { active, direction } = this.sort();
    const data = [...this.filtered()];
    if (!active || !direction) return data;
    return data.sort((a, b) =>
      String(a[active] ?? '').localeCompare(String(b[active] ?? ''), undefined,
        { numeric: true }) * (direction === 'asc' ? 1 : -1));
  });

  paged = computed(() => {
    const s = this.pageIndex() * this.pageSize();
    return this.sorted().slice(s, s + this.pageSize());
  });

  onSort(e: Sort) {
    this.sort.set(e);
    this.pageIndex.set(0);
  }

  onPage(e: PageEvent) {
    this.pageIndex.set(e.pageIndex);
    this.pageSize.set(e.pageSize);
  }

  ngOnInit() {
    this.load();
    this.api.list('patients').subscribe((r) => this.patients.set(r));
    this.api.options().subscribe((o) => {
      this.types.set(o.encounter_type_options ?? []);
      this.statuses.set(o.encounter_status_options ?? []);
    });
  }

  load() {
    this.api.list('encounters').subscribe((r) => this.rows.set(r));
  }

  lineTotal(e: any): number {
    return (e.products ?? []).reduce(
      (s: number, p: any) => s + p.quantity * p.unit_price_at_time, 0);
  }

  childCount(e: any): number {
    return (e.products ?? []).length + (e.labs ?? []).length
      + (e.medications ?? []).length + (e.treatment ? 1 : 0);
  }

  toggleExpand(id: number) {
    this.expanded.set(this.expanded() === id ? null : id);
  }

  openPatient(row: any) {
    this.selectedPatientId.set(row.patient_id);
    setTimeout(() => document.getElementById('patient-encounters-card')
      ?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }

  patientLabel(pid: number | null): string {
    const p = this.patients().find((x) => x.id === pid);
    return p ? `${p.last_name}, ${p.first_name} (${p.mrn})` : '—';
  }
}
