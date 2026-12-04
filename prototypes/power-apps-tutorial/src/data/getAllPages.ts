import type { IOperationResult } from '@microsoft/power-apps/data'
import type { IGetAllOptions } from '../generated/models/CommonModels'

/**
 * Fetches every page from a generated Dataverse `getAll` method by following
 * its `skipToken`. If any page fails, returns that failure instead of partial data.
 */
export async function getAllPages<T>(
  getPage: (options: IGetAllOptions) => Promise<IOperationResult<T[]>>,
  orderBy: string[],
): Promise<IOperationResult<T[]>> {
  const records: T[] = []
  let skipToken: string | undefined
  do {
    const result = await getPage({ orderBy, skipToken })
    if (!result.success) return result
    records.push(...result.data)
    skipToken = result.skipToken
  } while (skipToken)
  return { success: true, data: records }
}
