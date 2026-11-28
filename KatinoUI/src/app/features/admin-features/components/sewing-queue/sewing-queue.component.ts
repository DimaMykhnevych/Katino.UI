import { Component, OnDestroy, OnInit } from '@angular/core';
import {
  FormBuilder,
  FormControl,
  FormGroup,
  Validators,
} from '@angular/forms';
import { MatTableDataSource } from '@angular/material/table';
import { ToastrService } from 'ngx-toastr';
import { Observable, Subject, of } from 'rxjs';
import { catchError, finalize, takeUntil } from 'rxjs/operators';

import { GetSewingQueueItems } from 'src/app/core/models/sewing-queue/get-sewing-queue-items';
import { SewingQueueItem } from 'src/app/core/models/sewing-queue/sewing-queue-item';
import { SubmitSewedReport } from 'src/app/core/models/sewing-queue/submit-sewed-report';
import { SubmitSewedReportCommand } from 'src/app/core/models/sewing-queue/submit-sewed-report-command';
import { OrderItemService } from '../../services/order-item.service';
import { TranslateService } from '@ngx-translate/core';
import { BreakpointObserver, Breakpoints } from '@angular/cdk/layout';
import { GroupedSewingQueueItem } from 'src/app/core/models/sewing-queue/grouped-sewing-queue-item';
import { PhotoItem } from 'src/app/features/common-components/components/photo-overlay/photo-overlay.component';
import { ProductPhoto } from 'src/app/core/models/product-photo';
import { CurrentUserService } from 'src/app/core/permission/services/current-user.service';
import { Roles } from 'src/app/core/models/roles';
import { ProductVariant } from 'src/app/core/models/product-variant';
import { Sewer } from 'src/app/core/models/sewer';
import { UserService } from '../../services/user.service';

@Component({
  selector: 'app-sewing-queue',
  templateUrl: './sewing-queue.component.html',
  styleUrls: ['./sewing-queue.component.scss'],
})
export class SewingQueueComponent implements OnInit, OnDestroy {
  private readonly DESKTOP_COLUMNS: string[] = [
    'product',
    'toProduce',
    'custom',
    'actual',
  ];

  private readonly MOBILE_COLUMNS: string[] = ['info', 'actual'];

  public isLoading = false;
  public isMobile = false;
  public resultsAmount = 0;

  public dataSource = new MatTableDataSource<SewingQueueItem>([]);
  public displayedColumns: string[] = this.DESKTOP_COLUMNS;

  public actualForms = new Map<string, FormGroup>();

  public isSubmittingAll = false;

  public grouped: GroupedSewingQueueItem[] = [];
  public isGroupedLoading = false;

  public selectedPhotos: PhotoItem[] = [];
  public currentPhotoIndex = 0;
  public showPhotoOverlay = false;

  public extraItems: Array<{
    productVariant: ProductVariant;
    quantityCtrl: FormControl;
  }> = [];
  public isSubmittingExtra = false;

  public sewers: Sewer[] = [];
  public selectedSewerId: string | null = null;

  private _destroy$ = new Subject<void>();

  constructor(
    private _service: OrderItemService,
    private _fb: FormBuilder,
    private _toastr: ToastrService,
    private _translate: TranslateService,
    private _bp: BreakpointObserver,
    private _currentUser: CurrentUserService,
    private _userService: UserService,
  ) {}

  public get isAdminOrOwner(): boolean {
    const role = this._currentUser.userInfo?.role;
    return role === Roles.Admin || role === Roles.Owner;
  }

  public get isReadOnly(): boolean {
    return this._currentUser.userInfo?.role === Roles.DirectManager;
  }

  public get canFilterBySewer(): boolean {
    return this.isAdminOrOwner || this.isReadOnly;
  }

  public ngOnInit(): void {
    this._bp
      .observe([Breakpoints.Handset])
      .pipe(takeUntil(this._destroy$))
      .subscribe((r) => {
        this.isMobile = r.matches;
        this.displayedColumns = this.isMobile
          ? this.MOBILE_COLUMNS
          : this.DESKTOP_COLUMNS;
      });

    if (this.canFilterBySewer) {
      this.loadSewers();
    }

    this.loadQueue();
    this.loadGrouped();
  }

  public loadSewers(): void {
    this._userService
      .getSewers()
      .pipe(
        catchError(() => of([] as Sewer[])),
        takeUntil(this._destroy$),
      )
      .subscribe((sewers) => {
        this.sewers = sewers ?? [];
      });
  }

  public onSewerChange(sewerId: string | null): void {
    this.selectedSewerId = sewerId;
    this.loadQueue();
    this.loadGrouped();
  }

  public ngOnDestroy(): void {
    this._destroy$.next();
    this._destroy$.complete();
  }

  public loadQueue(): void {
    this.isLoading = true;

    this._service
      .getSewingQueue(this.selectedSewerId)
      .pipe(
        catchError((err) => this.onCatchError(err)),
        finalize(() => (this.isLoading = false)),
        takeUntil(this._destroy$),
      )
      .subscribe((resp: GetSewingQueueItems) => {
        const items = resp?.sewingQueueItems ?? [];
        this.resultsAmount = items.reduce(
          (sum, item) => sum + (item.quantityToProduce ?? 0),
          0,
        );
        this.dataSource.data = items;
        this.rebuildActualForms(items);
      });
  }

  public getRowKey(row: SewingQueueItem): string {
    if (row.isCustomTailoring) {
      return `custom:${row.orderItemId}`;
    }

    if (row.isIncomingReturn) {
      return `return:${row.orderItemId ?? row.productVariantId}`;
    }

    // Regular rows with a comment are not merged on the backend, so they keep their own orderItemId
    // and must not share the `pv:` key (and form control) with the merged row of the same variant.
    if (this.isCommentedItem(row)) {
      return `item:${row.orderItemId}`;
    }

    return `pv:${row.productVariantId}`;
  }

  // A regular (non-custom, non-return) row that still carries its orderItemId: the backend keeps such
  // rows separate because of their comment, and the sewn quantity goes to that exact order item.
  public isCommentedItem(row: SewingQueueItem): boolean {
    return !row.isCustomTailoring && !row.isIncomingReturn && !!row.orderItemId;
  }

  // Rows tied to one specific order item: sewn quantity is capped by quantityToProduce.
  public isOrderSpecific(row: SewingQueueItem): boolean {
    return (
      row.isCustomTailoring || row.isIncomingReturn || this.isCommentedItem(row)
    );
  }

  public getActualControl(row: SewingQueueItem): FormControl {
    const key = this.getRowKey(row);
    const form = this.actualForms.get(key);
    return form?.get('actual') as FormControl;
  }

  public getFilledRowsCount(): number {
    return this.dataSource.data.filter((row) => this.hasValue(row)).length;
  }

  public canSubmitAll(): boolean {
    if (this.isSubmittingAll) return false;

    const filledRows = this.dataSource.data.filter((row) => this.hasValue(row));
    if (filledRows.length === 0) return false;

    return filledRows.every((row) => this.isRowValidForSubmit(row));
  }

  public submitAll(): void {
    const filledRows = this.dataSource.data.filter((row) => this.hasValue(row));

    if (filledRows.length === 0) {
      return;
    }

    for (const row of filledRows) {
      this.getActualControl(row)?.markAsTouched();
    }

    const invalidRow = filledRows.find((row) => !this.isRowValidForSubmit(row));
    if (invalidRow) {
      this._toastr.error(this._t('sewingQueue.toastr.invalidBatch'));
      return;
    }

    const reportItems: SubmitSewedReport[] = filledRows.map((row) => ({
      productVariantId: row.productVariantId,
      actualSewedQuantity: Number(this.getActualControl(row)?.value ?? 0),
      orderItemId: this.isOrderSpecific(row) ? row.orderItemId : undefined,
      isCommentedItem: this.isCommentedItem(row),
    }));

    const req: SubmitSewedReportCommand = {
      reportItems,
    };

    this.isSubmittingAll = true;

    this._service
      .submitSewingReport(req)
      .pipe(
        catchError((err) => this.onSubmitError(err)),
        finalize(() => (this.isSubmittingAll = false)),
        takeUntil(this._destroy$),
      )
      .subscribe((ok: boolean) => {
        if (!ok) {
          this._toastr.error(this._t('sewingQueue.toastr.submitFailed'));
          return;
        }

        this._toastr.success(this._t('sewingQueue.toastr.submittedBatch'));
        this.loadQueue();
        this.loadGrouped();
      });
  }

  public openPhotos(photos: ProductPhoto[]): void {
    this.selectedPhotos = photos;
    this.currentPhotoIndex = 0;
    this.showPhotoOverlay = true;
  }

  public closePhotos(): void {
    this.showPhotoOverlay = false;
    this.selectedPhotos = [];
  }

  public onPhotoIndexChange(index: number): void {
    this.currentPhotoIndex = index;
  }

  public onExtraProductSelected(pv: ProductVariant): void {
    if (this.extraItems.some((i) => i.productVariant.id === pv.id)) return;
    this.extraItems.push({
      productVariant: pv,
      quantityCtrl: new FormControl(null, [
        Validators.required,
        Validators.min(1),
      ]),
    });
  }

  public removeExtraItem(index: number): void {
    this.extraItems.splice(index, 1);
  }

  public canSubmitExtra(): boolean {
    if (this.isSubmittingExtra || this.extraItems.length === 0) return false;
    return this.extraItems.every(
      (i) => i.quantityCtrl.valid && i.quantityCtrl.value != null,
    );
  }

  public submitExtra(): void {
    this.extraItems.forEach((i) => i.quantityCtrl.markAsTouched());

    if (this.extraItems.some((i) => i.quantityCtrl.invalid)) {
      this._toastr.error(this._t('sewingQueue.toastr.invalidBatch'));
      return;
    }

    const reportItems: SubmitSewedReport[] = this.extraItems.map((i) => ({
      productVariantId: i.productVariant.id,
      actualSewedQuantity: Number(i.quantityCtrl.value),
      orderItemId: undefined,
    }));

    this.isSubmittingExtra = true;

    this._service
      .submitSewingReport({ reportItems })
      .pipe(
        catchError((err) => this.onSubmitError(err)),
        finalize(() => (this.isSubmittingExtra = false)),
        takeUntil(this._destroy$),
      )
      .subscribe((ok: boolean) => {
        if (!ok) {
          this._toastr.error(this._t('sewingQueue.toastr.submitFailed'));
          return;
        }
        this._toastr.success(this._t('sewingQueue.toastr.submittedExtra'));
        this.extraItems = [];
        this.loadGrouped();
        this.loadQueue();
      });
  }

  public totalQuantity(g: GroupedSewingQueueItem): number {
    return (g.items ?? []).reduce(
      (sum, row) => sum + (row.quantityToProduce || 0),
      0
    );
  }

  public productTitle(row: SewingQueueItem): string {
    const pv = row.productVariant;
    const name = pv?.product?.name ?? '';
    const color = pv?.color?.name ?? '';
    const size = pv?.size?.name ?? '';
    const parts = [name, color, size].filter(Boolean);
    return parts.length ? parts.join(' • ') : row.productVariantId;
  }

  public isSendUntilSoon(row: SewingQueueItem): boolean {
    if (!row.isIncomingReturn || !row.sendUntil) return false;

    const sendDate =
      row.sendUntil instanceof Date ? row.sendUntil : new Date(row.sendUntil);
    const today = this.dayKey(new Date());
    const send = this.dayKey(sendDate);
    const twoDaysAhead = today + 2 * 24 * 60 * 60 * 1000;

    return send <= twoDaysAhead;
  }

  public groupCardClass(g: GroupedSewingQueueItem): string {
    const d =
      g.sendUntilDate instanceof Date
        ? g.sendUntilDate
        : new Date(g.sendUntilDate as any);

    const k = this.dayKey(d);
    const today = this.dayKey(new Date());

    if (k < today) return 'card-overdue';
    if (k === today) return 'card-today';

    const threeDaysAhead = today + 3 * 24 * 60 * 60 * 1000;
    if (k <= threeDaysAhead) return 'card-soon';

    return 'card-future';
  }

  public loadGrouped(): void {
    this.isGroupedLoading = true;

    this._service
      .getSewingQueueGrouped(this.selectedSewerId)
      .pipe(
        catchError(() => of([] as GroupedSewingQueueItem[])),
        finalize(() => (this.isGroupedLoading = false)),
        takeUntil(this._destroy$),
      )
      .subscribe((groups) => {
        this.grouped = (groups ?? []).map((g) => ({
          ...g,
          sendUntilDate:
            g.sendUntilDate instanceof Date
              ? g.sendUntilDate
              : new Date(g.sendUntilDate as any),
          items: g.items ?? [],
        }));
      });
  }

  private dayKey(d: Date): number {
    const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    return x.getTime();
  }

  private rebuildActualForms(items: SewingQueueItem[]): void {
    this.actualForms.clear();

    for (const it of items) {
      const key = this.getRowKey(it);

      const maxValidators = this.isOrderSpecific(it)
        ? [Validators.max(it.quantityToProduce)]
        : [];

      this.actualForms.set(
        key,
        this._fb.group({
          actual: new FormControl(
            { value: null, disabled: this.isReadOnly },
            [Validators.min(1), ...maxValidators],
          ),
        }),
      );
    }
  }

  private hasValue(row: SewingQueueItem): boolean {
    const value = this.getActualControl(row)?.value;
    return value !== null && value !== undefined && value !== '';
  }

  private isRowValidForSubmit(row: SewingQueueItem): boolean {
    const ctrl = this.getActualControl(row);
    if (!ctrl) return false;

    const actual = Number(ctrl.value ?? 0);
    if (actual <= 0) return false;

    if (this.isOrderSpecific(row) && actual > row.quantityToProduce) {
      return false;
    }

    return ctrl.valid;
  }

  private onCatchError(error: any): Observable<GetSewingQueueItems> {
    this._toastr.error(this._t('common.somethingWentWrong'));
    return of({ sewingQueueItems: [], resultsAmount: 0 });
  }

  private onSubmitError(error: any): Observable<boolean> {
    this._toastr.error(this._t('sewingQueue.toastr.submitFailed'));
    return of(false);
  }

  private _t(key: string): string {
    return this._translate.instant(key);
  }
}
