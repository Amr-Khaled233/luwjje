'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { useForm, Controller, type Resolver } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input, Select, Checkbox } from '@/components/ui/field';
import { Modal } from '@/components/dashboard/modal';
import { ImageUploader } from '@/components/dashboard/image-uploader';
import { BilingualField } from '@/components/dashboard/bilingual-field';
import {
  ColourwayEditor,
  emptyColourway,
  type Colourway,
} from '@/components/dashboard/colourway-editor';
import { useToast } from '@/components/ui/toast';
import { useDash } from './dashboard-i18n';
import { fmt } from '@/i18n/dictionaries';
import { productFormSchema, type ProductFormInput } from '@/lib/validations';
import { FormProblems, type FormProblem } from '@/components/dashboard/form-problems';
import { saveProduct } from '@/app/actions/dashboard';
import { slugify, DESCRIPTION_WORD_LIMIT } from '@/lib/utils';
import type { AdminCategory } from './products-manager';

export interface EditableProduct {
  id?: string;
  name: string;
  nameAr: string;
  slug: string;
  description: string;
  descriptionAr: string;
  price: number;
  compareAtPrice: number | null;
  sku: string | null;
  categoryIds: string[];
  categoryName?: string | null;
  status: string;
  isBestSeller: boolean;
  bestSellerOrder: number;
  soldCount: number;
  images: { url: string; alt: string }[];
  variants: {
    id?: string;
    colorName: string;
    colorNameAr: string;
    colorHex: string;
    size: string | null;
    sku: string;
    stock: number;
  }[];
}

const EMPTY: ProductFormInput = {
  name: '',
  nameAr: '',
  slug: '',
  // Filled from the colourway editor on submit.
  description: '',
  descriptionAr: '',
  price: 0,
  compareAtPrice: null,
  sku: '',
  categoryIds: [],
  status: 'PUBLISHED',
  isBestSeller: false,
  bestSellerOrder: 0,
  images: [],
};

export function ProductEditor({
  open,
  product,
  categories,
  currencySymbol,
  onClose,
}: {
  open: boolean;
  product: EditableProduct | null;
  categories: AdminCategory[];
  currencySymbol: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const { d } = useDash();
  const [serverError, setServerError] = React.useState<string | null>(null);

  /**
   * The resolver validates everything except `variants`. The form edits
   * colourways and flattens them on submit, so validating the variant array
   * here would fail against a placeholder the form never writes to — and pin
   * the error to a field that is not on screen, which is exactly how a Create
   * button ends up doing nothing at all.
   */
  const form = useForm<ProductFormInput>({
    resolver: zodResolver(productFormSchema) as Resolver<ProductFormInput>,
    defaultValues: EMPTY,
  });

  const [problems, setProblems] = React.useState<FormProblem[]>([]);
  const colourRef = React.useRef<HTMLElement>(null);
  const imageRef = React.useRef<HTMLElement>(null);

  // Colourways live outside the form: the shape the shop owner edits (one
  // colour, many sizes) is not the shape the database stores (one row per
  // colour-and-size), and they are flattened on submit.
  const [colourways, setColourways] = React.useState<Colourway[]>([emptyColourway()]);
  const [colourError, setColourError] = React.useState<string | null>(null);

  // Reload the form whenever a different product is opened.
  React.useEffect(() => {
    if (!open) return;
    setServerError(null);

    if (product) {
      form.reset({
        id: product.id,
        name: product.name,
        nameAr: product.nameAr,
        slug: product.slug,
        description: product.description,
        descriptionAr: product.descriptionAr,
        price: product.price,
        compareAtPrice: product.compareAtPrice,
        sku: product.sku ?? '',
        categoryIds: product.categoryIds,
        status: product.status === 'DRAFT' ? 'DRAFT' : 'PUBLISHED',
        isBestSeller: product.isBestSeller,
        bestSellerOrder: product.bestSellerOrder,
        images: product.images.map((i) => ({ url: i.url, alt: i.alt })),
      });

      // Regroup the stored rows back into one entry per colour.
      const grouped: Colourway[] = [];
      for (const v of product.variants) {
        const existing = grouped.find(
          (c) => c.colorName === v.colorName && c.colorHex === v.colorHex,
        );
        const entry = { id: v.id, size: v.size ?? '', stock: v.stock };
        if (existing) existing.sizes.push(entry);
        else {
          grouped.push({
            colorName: v.colorName,
            colorNameAr: v.colorNameAr,
            colorHex: v.colorHex,
            sizes: [entry],
          });
        }
      }
      setColourways(grouped.length ? grouped : [emptyColourway()]);
    } else {
      form.reset(EMPTY);
      setColourways([emptyColourway()]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, product?.id]);

  /** Walks the person to a field and puts the cursor in it. */
  const focusField = (name: keyof ProductFormInput) => () => {
    form.setFocus(name);
    const el = document.getElementsByName(name)[0];
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const scrollTo = (ref: React.RefObject<HTMLElement | null>) => () =>
    ref.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });

  /** Everything wrong with the colourways, phrased for the shop owner. */
  function colourProblems(): FormProblem[] {
    const found: FormProblem[] = [];

    if (colourways.length === 0) {
      found.push({ message: d.products.needOneColour, goTo: scrollTo(colourRef) });
      return found;
    }

    colourways.forEach((colour, i) => {
      const where = colour.colorName.trim() || fmt(d.products.colourNumber, { n: i + 1 });

      if (!colour.colorName.trim()) {
        found.push({
          message: fmt(d.products.colourNeedsName, { n: i + 1 }),
          goTo: scrollTo(colourRef),
        });
      }
      if (!/^#[0-9a-fA-F]{6}$/.test(colour.colorHex)) {
        found.push({
          message: fmt(d.products.colourBadHex, { colour: where }),
          goTo: scrollTo(colourRef),
        });
      }
      if (colour.sizes.length === 0) {
        found.push({
          message: fmt(d.products.colourNeedsSize, { colour: where }),
          goTo: scrollTo(colourRef),
        });
      }
      if (colour.sizes.some((s) => !Number.isFinite(s.stock) || s.stock < 0)) {
        found.push({
          message: fmt(d.products.colourBadStock, { colour: where }),
          goTo: scrollTo(colourRef),
        });
      }
    });

    return found;
  }

  /** Runs when the resolver rejects, so nothing fails silently below the fold. */
  function onInvalid() {
    const labels: Partial<Record<keyof ProductFormInput, string>> = {
      name: d.products.productName,
      price: d.common.price,
      compareAtPrice: d.products.compareAt,
      description: d.common.description,
      categoryIds: d.nav.categories,
    };

    const fromForm = Object.entries(form.formState.errors).map(([field, error]) => ({
      message: `${labels[field as keyof ProductFormInput] ?? field} — ${
        (error as { message?: string })?.message ?? d.common.checkThisField
      }`,
      goTo: focusField(field as keyof ProductFormInput),
    }));

    setProblems([...fromForm, ...colourProblems()]);
  }

  async function onSubmit(values: ProductFormInput) {
    setServerError(null);
    setColourError(null);

    // The colourways are outside the resolver, so they are checked here.
    const found = colourProblems();
    if (found.length) {
      setProblems(found);
      setColourError(found[0].message);
      return;
    }
    setProblems([]);

    // One database row per colour-and-size, which is what carries stock and
    // what an order line points at.
    const variants = colourways.flatMap((c) =>
      c.sizes.map((s) => ({
        id: s.id,
        colorName: c.colorName.trim(),
        colorNameAr: c.colorNameAr.trim(),
        colorHex: c.colorHex,
        size: s.size || null,
        stock: s.stock,
      })),
    );

    const result = await saveProduct({
      ...values,
      slug: slugify(values.name),
      variants,
    });

    if (!result.ok) {
      setServerError(result.error ?? d.common.couldNotSave);
      if (result.fieldErrors) {
        const server: FormProblem[] = [];
        for (const [field, message] of Object.entries(result.fieldErrors)) {
          form.setError(field as keyof ProductFormInput, { message });
          server.push({ message, goTo: focusField(field as keyof ProductFormInput) });
        }
        setProblems(server);
      }
      return;
    }

    toast(product ? d.products.savedLive : d.products.created);
    router.refresh();
    onClose();
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={product ? `${d.common.edit} — ${product.name}` : d.products.addNew}
      description={d.products.saveHint}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={form.formState.isSubmitting}>{d.common.cancel}</Button>
          <Button
            onClick={form.handleSubmit(onSubmit, onInvalid)}
            disabled={form.formState.isSubmitting}
          >
            {form.formState.isSubmitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" /> {d.common.saving}
              </>
            ) : product ? (
              d.common.saveChanges
            ) : (
              d.products.createProduct
            )}
          </Button>
        </>
      }
    >
      <form
        onSubmit={form.handleSubmit(onSubmit, onInvalid)}
        noValidate
        className="flex flex-col gap-8"
      >
        <FormProblems problems={problems} />

        {serverError && (
          <p className="border border-error p-3 text-body-sm text-error">{serverError}</p>
        )}

        {/* ------------------------------------------------------- basics */}
        <section className="grid grid-cols-1 gap-6 md:grid-cols-2">
          <Controller
            control={form.control}
            name="name"
            render={({ field: en }) => (
              <Controller
                control={form.control}
                name="nameAr"
                render={({ field: ar }) => (
                  <BilingualField
                    label={d.products.productName}
                    required
                    className="md:col-span-2"
                    placeholder="The Classic Snood"
                    placeholderAr="سنود كلاسيك"
                    english={{ value: en.value, onChange: en.onChange }}
                    arabic={{ value: ar.value, onChange: ar.onChange }}
                    errorEn={form.formState.errors.name?.message}
                    errorAr={form.formState.errors.nameAr?.message}
                  />
                )}
              />
            )}
          />
          {/* The URL is generated from the name — one less thing to invent. */}
          {/* Several categories at once — tap each one the product belongs to. */}
          <Controller
            control={form.control}
            name="categoryIds"
            render={({ field }) => {
              const chosen = field.value ?? [];
              const toggle = (id: string) =>
                field.onChange(chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id]);
              return (
                <fieldset className="flex flex-col gap-2">
                  <legend className="label-caps mb-2 text-secondary">{d.nav.categories}</legend>
                  <div className="flex flex-wrap gap-2">
                    {categories.map((c) => {
                      const on = chosen.includes(c.id);
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => toggle(c.id)}
                          aria-pressed={on}
                          className={
                            'label-caps border px-3.5 py-2 transition-colors ' +
                            (on
                              ? 'border-navy bg-navy text-background'
                              : 'border-outline-variant text-secondary hover:border-navy hover:text-on-surface')
                          }
                        >
                          {c.name}
                        </button>
                      );
                    })}
                  </div>
                  <p className="text-body-sm text-tertiary">{d.products.categoriesHint}</p>
                  {chosen.length === 0 && (
                    <p className="text-body-sm text-secondary">{d.products.uncategorised}</p>
                  )}
                </fieldset>
              );
            }}
          />

          <Input
            label={`${d.products.compareAt} (${currencySymbol})`}
            type="number"
            step="0.01"
            min="0"
            hint={d.products.compareAtHint}
            error={form.formState.errors.compareAtPrice?.message}
            {...form.register('compareAtPrice')}
          />
          <Input
            label={`${d.common.price} (${currencySymbol})`}
            type="number"
            step="0.01"
            min="0"
            required
            error={form.formState.errors.price?.message}
            {...form.register('price')}
          />

          <Controller
            control={form.control}
            name="description"
            render={({ field: en }) => (
              <Controller
                control={form.control}
                name="descriptionAr"
                render={({ field: ar }) => (
                  <BilingualField
                    label={d.common.description}
                    rows={5}
                    maxWords={DESCRIPTION_WORD_LIMIT}
                    className="md:col-span-2"
                    english={{ value: en.value, onChange: en.onChange }}
                    arabic={{ value: ar.value, onChange: ar.onChange }}
                    errorEn={form.formState.errors.description?.message}
                    errorAr={form.formState.errors.descriptionAr?.message}
                  />
                )}
              />
            )}
          />
        </section>

        {/* ------------------------------------------------------- images */}
        <section ref={imageRef}>
          <Controller
            control={form.control}
            name="images"
            render={({ field }) => (
              <ImageUploader
                label={d.common.images}
                hint={d.images.hint}
                value={field.value}
                onChange={(images) =>
                  field.onChange(images.map((i) => ({ ...i, isPrimary: false, isHover: false })))
                }
              />
            )}
          />
        </section>

        {/* -------------------------------------------------- colourways */}
        <section ref={colourRef}>
          <ColourwayEditor
            value={colourways}
            onChange={setColourways}
            errors={colourError ?? undefined}
          />
        </section>

        {/* ---------------------------------------------------- publishing */}
        <section className="flex flex-wrap items-end gap-8 border-t border-outline-variant pt-6">
          <Select
            label={d.common.status}
            containerClassName="min-w-[200px]"
            {...form.register('status')}
          >
            <option value="PUBLISHED">{d.products.publishedVisible}</option>
            <option value="DRAFT">{d.products.draftHidden}</option>
          </Select>

          <Controller
            control={form.control}
            name="isBestSeller"
            render={({ field }) => (
              <div className="pb-3">
                <Checkbox
                  checked={field.value}
                  onChange={(e) => field.onChange(e.target.checked)}
                  label={d.products.showInBestSellers}
                />
              </div>
            )}
          />
        </section>
      </form>
    </Modal>
  );
}
