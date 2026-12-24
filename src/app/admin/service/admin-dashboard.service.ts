import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { DashboardService } from './dashboard.service';

@Injectable({
  providedIn: 'root'
})
export class AdminDashboardService {

  constructor(private dashboard: DashboardService) { }

  getDashboardInfo<T>(): Observable<T> {
    return this.dashboard.getDashboardInfo<T>();
  }
}
