import type { Metadata } from 'next';
import { ContentPage, contentPageMetadata } from '@/components/storefront/content-page';

export const dynamic = 'force-dynamic';

export async function generateMetadata(props: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const params = await props.params;
  return contentPageMetadata(params.slug);
}

export default async function Page(props: { params: Promise<{ slug: string }> }) {
  const params = await props.params;
  return <ContentPage slug={params.slug} />;
}
