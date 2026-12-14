// @vitest-environment jsdom
import { useState } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { FileList } from '../../src/renderer/src/components/FileManager/FileList';
import type { FileEntry } from '../../src/shared/types/storage';

const mockEntries: FileEntry[] = [
  { name: 'config.json', path: '/config.json', size: 120, isDirectory: false, mtime: '2026-09-15 10:00' },
  { name: 'documents', path: '/documents', size: 0, isDirectory: true, mtime: '2026-09-15 11:00' },
  { name: 'image.png', path: '/image.png', size: 2048, isDirectory: false, mtime: '2026-09-15 12:00' },
  { name: 'backup.tar.gz', path: '/backup.tar.gz', size: 1048576, isDirectory: false, mtime: '2026-09-15 09:00' },
];

describe('FileList Component', () => {
  it('renders all entries when no filter is provided', () => {
    render(
      <FileList
        entries={mockEntries}
        loading={false}
        selectedPaths={new Set()}
        onSelectionChange={vi.fn()}
        onOpen={vi.fn()}
      />
    );

    expect(screen.getByText('documents')).toBeInTheDocument();
    expect(screen.getByText('config.json')).toBeInTheDocument();
    expect(screen.getByText('image.png')).toBeInTheDocument();
    expect(screen.getByText('backup.tar.gz')).toBeInTheDocument();
  });

  it('filters entries case-insensitively based on filterText', () => {
    render(
      <FileList
        entries={mockEntries}
        loading={false}
        selectedPaths={new Set()}
        onSelectionChange={vi.fn()}
        onOpen={vi.fn()}
        filterText="DOC"
      />
    );

    expect(screen.getByText('documents')).toBeInTheDocument();
    expect(screen.queryByText('config.json')).not.toBeInTheDocument();
    expect(screen.queryByText('image.png')).not.toBeInTheDocument();
    expect(screen.getByText('1 of 4')).toBeInTheDocument();
  });

  it('shows no match message when filter yields zero results', () => {
    render(
      <FileList
        entries={mockEntries}
        loading={false}
        selectedPaths={new Set()}
        onSelectionChange={vi.fn()}
        onOpen={vi.fn()}
        filterText="nonexistent"
      />
    );

    expect(screen.getByText('No files match "nonexistent"')).toBeInTheDocument();
  });

  it('renders permissions header and symbolic permissions by default with tooltip, and supports octal and windowsLocal modes', () => {
    const permEntries: FileEntry[] = [
      { name: 'app.sh', path: '/app.sh', size: 100, isDirectory: false, permissions: '755' },
    ];

    const { rerender } = render(
      <FileList
        entries={permEntries}
        loading={false}
        selectedPaths={new Set()}
        onSelectionChange={vi.fn()}
        onOpen={vi.fn()}
      />
    );

    // The accessible name starts with the visible text ("Perms"), then spells it out.
    expect(screen.getByRole('button', { name: 'Perms (permissions)' })).toBeInTheDocument();
    const symbolicText = screen.getByText('rwxr-xr-x');
    expect(symbolicText).toBeInTheDocument();
    expect(symbolicText.closest('[role="gridcell"]')).toHaveAttribute(
      'title',
      'rwxr-xr-x (0755) — Owner: read, write, execute · Group: read, execute · Others: read, execute'
    );

    // Octal format shows numeric mode with the same explanatory tooltip
    rerender(
      <FileList
        entries={permEntries}
        loading={false}
        selectedPaths={new Set()}
        onSelectionChange={vi.fn()}
        onOpen={vi.fn()}
        permissionsFormat="octal"
      />
    );
    const octalText = screen.getByText('755');
    expect(octalText).toBeInTheDocument();
    expect(octalText.closest('[role="gridcell"]')).toHaveAttribute(
      'title',
      'rwxr-xr-x (0755) — Owner: read, write, execute · Group: read, execute · Others: read, execute'
    );

    // Local Windows mode shows Attributes column, empty cell for normal files (with full-height hover target), and ACL tooltip
    const winEntries: FileEntry[] = [
      { name: 'normal.txt', path: 'C:\\normal.txt', size: 10, isDirectory: false, permissions: '' },
      { name: 'locked.txt', path: 'C:\\locked.txt', size: 10, isDirectory: false, permissions: 'Read-only' },
    ];
    rerender(
      <FileList
        entries={winEntries}
        loading={false}
        selectedPaths={new Set()}
        onSelectionChange={vi.fn()}
        onOpen={vi.fn()}
        permissionsFormat="octal"
        permissionsColumnMode="windowsLocal"
      />
    );
    expect(screen.getByRole('button', { name: 'Attributes' })).toBeInTheDocument();
    expect(screen.getByRole('separator', { name: 'Resize Size and Attributes columns' })).toBeInTheDocument();
    expect(screen.getByRole('separator', { name: 'Resize Attributes and Modified columns' })).toBeInTheDocument();
    const lockedRow = screen.getByText('locked.txt').closest('[role="row"]') as HTMLElement;
    const lockedCell = within(lockedRow).getAllByRole('gridcell')[2];
    expect(lockedCell).toHaveTextContent('Read-only');
    expect(lockedCell).toHaveAttribute(
      'title',
      'Windows uses access control lists. Use Change Attributes, or Show in Explorer → Properties → Security.'
    );
    const normalRow = screen.getByText('normal.txt').closest('[role="row"]') as HTMLElement;
    const normalCell = within(normalRow).getAllByRole('gridcell')[2];
    expect(normalCell).toHaveTextContent('');
    expect(normalCell.className).toContain('self-stretch');
    expect(normalCell).toHaveAttribute(
      'title',
      'Windows uses access control lists. Use Change Attributes, or Show in Explorer → Properties → Security.'
    );
  });

  it('does not trigger onEntryDragLeave when dragging across a child cell inside the same row', () => {
    const onEntryDragLeave = vi.fn();
    render(
      <FileList
        entries={[{ name: 'folder', path: '/folder', size: 0, isDirectory: true, permissions: '755' }]}
        loading={false}
        selectedPaths={new Set()}
        onSelectionChange={vi.fn()}
        onOpen={vi.fn()}
        isDropTarget={() => true}
        onEntryDragLeave={onEntryDragLeave}
      />
    );
    const row = screen.getByText('folder').closest('[role="row"]') as HTMLElement;
    const permCell = within(row).getAllByRole('gridcell')[2];
    const innerLeave = new MouseEvent('dragleave', { bubbles: true, relatedTarget: permCell });
    fireEvent(row, innerLeave);
    expect(onEntryDragLeave).not.toHaveBeenCalled();

    const outerLeave = new MouseEvent('dragleave', { bubbles: true, relatedTarget: document.body });
    fireEvent(row, outerLeave);
    expect(onEntryDragLeave).toHaveBeenCalledTimes(1);
  });

  it('distinguishes symlinks (file and folder) and special files with dedicated icons, styling, and tooltips', () => {
    render(
      <FileList
        entries={[
          { name: 'resolv.conf', path: '/etc/resolv.conf', size: 926, isDirectory: false, isSymlink: true, permissions: '644' },
          { name: 'current', path: '/app/current', size: 0, isDirectory: true, isSymlink: true, permissions: '755' },
          { name: 'docker.sock', path: '/var/run/docker.sock', size: 0, isDirectory: false, isSpecial: true, permissions: '660' },
          { name: 'plain.txt', path: '/etc/plain.txt', size: 10, isDirectory: false, permissions: '644' },
        ]}
        loading={false}
        selectedPaths={new Set()}
        onSelectionChange={vi.fn()}
        onOpen={vi.fn()}
      />
    );

    const fileLinkRow = screen.getByText('resolv.conf').closest('[role="row"]') as HTMLElement;
    expect(fileLinkRow).toHaveAttribute('data-entry-kind', 'file-symlink');
    expect(within(fileLinkRow).getAllByRole('gridcell')[0]).toHaveAttribute('title', 'Symbolic link');
    expect(screen.getByText('resolv.conf').className).toContain('italic');
    expect(fileLinkRow.querySelector('svg')?.getAttribute('class')).toContain('lucide-file-symlink');

    const dirLinkRow = screen.getByText('current').closest('[role="row"]') as HTMLElement;
    expect(dirLinkRow).toHaveAttribute('data-entry-kind', 'dir-symlink');
    expect(within(dirLinkRow).getAllByRole('gridcell')[0]).toHaveAttribute('title', 'Symbolic link (Folder)');
    expect(dirLinkRow.querySelector('svg')?.getAttribute('class')).toContain('lucide-folder-symlink');

    const specialRow = screen.getByText('docker.sock').closest('[role="row"]') as HTMLElement;
    expect(specialRow).toHaveAttribute('data-entry-kind', 'special');
    expect(within(specialRow).getAllByRole('gridcell')[0]).toHaveAttribute(
      'title',
      'Special file (socket, pipe, or device)'
    );
    expect(specialRow.querySelector('svg')?.getAttribute('class')).toContain('lucide-plug');

    const plainRow = screen.getByText('plain.txt').closest('[role="row"]') as HTMLElement;
    expect(plainRow).toHaveAttribute('data-entry-kind', 'file');
    expect(within(plainRow).getAllByRole('gridcell')[0]).not.toHaveAttribute('title');
  });

  it('is a grid: named, with column headers that expose the sort order, and rows of cells', () => {
    render(
      <FileList
        entries={mockEntries}
        loading={false}
        selectedPaths={new Set(['/config.json'])}
        onSelectionChange={vi.fn()}
        onOpen={vi.fn()}
      />
    );

    const grid = screen.getByRole('grid', { name: 'Files' });
    expect(grid).toHaveAttribute('aria-multiselectable', 'true');
    expect(grid).toHaveAttribute('aria-rowcount', String(mockEntries.length + 1));

    const headers = within(grid).getAllByRole('columnheader');
    expect(headers.map((h) => h.textContent?.replace(/[▲▼]/g, '').trim())).toEqual(['Name', 'Size', 'Perms', 'Modified']);
    // Name is the default sort: the header says so, the others are sortable but unsorted.
    expect(headers[0]).toHaveAttribute('aria-sort', 'ascending');
    expect(headers[1]).toHaveAttribute('aria-sort', 'none');

    // Rows (header row + one per entry) know their position, and each carries four cells.
    const rows = within(grid).getAllByRole('row');
    expect(rows).toHaveLength(mockEntries.length + 1);
    const firstDataRow = rows[1];
    expect(firstDataRow).toHaveAttribute('aria-rowindex', '2');
    expect(within(firstDataRow).getAllByRole('gridcell')).toHaveLength(4);
    expect(within(grid).getAllByRole('row', { selected: true })).toHaveLength(1);
  });

  it('flips the Name header to descending when it is clicked again', () => {
    render(
      <FileList
        entries={mockEntries}
        loading={false}
        selectedPaths={new Set()}
        onSelectionChange={vi.fn()}
        onOpen={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /^Name/ }));
    expect(screen.getAllByRole('columnheader')[0]).toHaveAttribute('aria-sort', 'descending');
  });

  it('virtualizes large collections of files efficiently', () => {
    const largeEntries: FileEntry[] = Array.from({ length: 1000 }, (_, i) => ({
      name: `file_${i}.txt`,
      path: `/file_${i}.txt`,
      size: 1024 * i,
      isDirectory: false,
      mtime: '2026-09-17 12:00',
    }));

    render(
      <FileList
        entries={largeEntries}
        loading={false}
        selectedPaths={new Set()}
        onSelectionChange={vi.fn()}
        onOpen={vi.fn()}
      />
    );

    // Initial window items should render
    expect(screen.getByText('file_0.txt')).toBeInTheDocument();
  });

  it('sets dropEffect to copy on dragOver for both files and directories', () => {
    const onEntryDragOver = vi.fn();
    render(
      <FileList
        entries={mockEntries}
        loading={false}
        selectedPaths={new Set()}
        onSelectionChange={vi.fn()}
        onOpen={vi.fn()}
        isDropTarget={(entry) => entry.isDirectory}
        onEntryDragOver={onEntryDragOver}
      />
    );

    const docRow = screen.getByText('documents').closest('[role="row"]')!;
    const fileRow = screen.getByText('config.json').closest('[role="row"]')!;

    const docDataTransfer = { dropEffect: 'none' };
    const preventDefaultDoc = vi.fn();
    fireEvent.dragOver(docRow, {
      dataTransfer: docDataTransfer,
      preventDefault: preventDefaultDoc,
    });
    expect(docDataTransfer.dropEffect).toBe('copy');
    expect(onEntryDragOver).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'documents' }),
      expect.anything()
    );

    const fileDataTransfer = { dropEffect: 'none' };
    const preventDefaultFile = vi.fn();
    fireEvent.dragOver(fileRow, {
      dataTransfer: fileDataTransfer,
      preventDefault: preventDefaultFile,
    });
    expect(fileDataTransfer.dropEffect).toBe('copy');
  });

  it('delegates drop on files or container to onPaneDrop, and directory drop to onEntryDrop', () => {
    const onEntryDrop = vi.fn();
    const onPaneDrop = vi.fn();

    render(
      <FileList
        entries={mockEntries}
        loading={false}
        selectedPaths={new Set()}
        onSelectionChange={vi.fn()}
        onOpen={vi.fn()}
        isDropTarget={(entry) => entry.isDirectory}
        onEntryDrop={onEntryDrop}
        onPaneDrop={onPaneDrop}
      />
    );

    const docRow = screen.getByText('documents').closest('[role="row"]')!;
    const fileRow = screen.getByText('config.json').closest('[role="row"]')!;

    // Dropping on folder calls onEntryDrop
    fireEvent.drop(docRow, { dataTransfer: {} });
    expect(onEntryDrop).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'documents' }),
      expect.anything()
    );

    // Dropping on file calls onPaneDrop
    fireEvent.drop(fileRow, { dataTransfer: {} });
    expect(onPaneDrop).toHaveBeenCalled();
  });

  it('moves keyboard focus to the requested path, so Enter opens the highlighted entry', () => {
    const onOpen = vi.fn();
    const props = { entries: mockEntries, loading: false, onSelectionChange: vi.fn(), onOpen };
    const { container, rerender } = render(<FileList {...props} selectedPaths={new Set(['/config.json'])} />);
    const listContainer = container.querySelector('[data-file-list="true"]')!;

    // The user clicked config.json last; a later action selects documents programmatically.
    fireEvent.click(screen.getByText('config.json').closest('[role="row"]') as HTMLElement);
    rerender(<FileList {...props} selectedPaths={new Set(['/documents'])} />);
    fireEvent.keyDown(listContainer, { key: 'Enter' });
    expect(onOpen).toHaveBeenLastCalledWith(expect.objectContaining({ path: '/config.json' }));

    rerender(<FileList {...props} selectedPaths={new Set(['/documents'])} focusRequest={{ path: '/documents', id: 1 }} />);
    fireEvent.keyDown(listContainer, { key: 'Enter' });
    expect(onOpen).toHaveBeenLastCalledWith(expect.objectContaining({ path: '/documents' }));
  });

  describe('Type-ahead search', () => {
    it('selects entry and displays badge when typing a single character', () => {
      const onSelectionChange = vi.fn();
      const { container } = render(
        <FileList
          entries={mockEntries}
          loading={false}
          selectedPaths={new Set()}
          onSelectionChange={onSelectionChange}
          onOpen={vi.fn()}
        />
      );

      const listContainer = container.querySelector('[data-file-list="true"]')!;
      fireEvent.keyDown(listContainer, { key: 'd' });

      expect(onSelectionChange).toHaveBeenCalledWith(new Set(['/documents']));
      expect(screen.getByTestId('typeahead-badge')).toHaveTextContent('d');
    });

    it('accumulates characters when typing multiple letters', () => {
      const onSelectionChange = vi.fn();
      const { container } = render(
        <FileList
          entries={mockEntries}
          loading={false}
          selectedPaths={new Set()}
          onSelectionChange={onSelectionChange}
          onOpen={vi.fn()}
        />
      );

      const listContainer = container.querySelector('[data-file-list="true"]')!;
      fireEvent.keyDown(listContainer, { key: 'c' });
      expect(onSelectionChange).toHaveBeenCalledWith(new Set(['/config.json']));

      fireEvent.keyDown(listContainer, { key: 'o' });
      expect(screen.getByTestId('typeahead-badge')).toHaveTextContent('co');
      expect(onSelectionChange).toHaveBeenLastCalledWith(new Set(['/config.json']));
    });

    it('cycles through entries with the same initial letter when repeating that letter', () => {
      const entriesWithSameLetter: FileEntry[] = [
        { name: 'apple.txt', path: '/apple.txt', size: 10, isDirectory: false },
        { name: 'avocado.txt', path: '/avocado.txt', size: 20, isDirectory: false },
        { name: 'banana.txt', path: '/banana.txt', size: 30, isDirectory: false },
      ];

      const onSelectionChange = vi.fn();
      const { container, rerender } = render(
        <FileList
          entries={entriesWithSameLetter}
          loading={false}
          selectedPaths={new Set()}
          onSelectionChange={onSelectionChange}
          onOpen={vi.fn()}
        />
      );

      const listContainer = container.querySelector('[data-file-list="true"]')!;

      // First 'a' -> apple.txt
      fireEvent.keyDown(listContainer, { key: 'a' });
      expect(onSelectionChange).toHaveBeenCalledWith(new Set(['/apple.txt']));

      // Rerender with selected apple.txt
      rerender(
        <FileList
          entries={entriesWithSameLetter}
          loading={false}
          selectedPaths={new Set(['/apple.txt'])}
          onSelectionChange={onSelectionChange}
          onOpen={vi.fn()}
        />
      );

      // Second 'a' -> avocado.txt
      fireEvent.keyDown(listContainer, { key: 'a' });
      expect(onSelectionChange).toHaveBeenCalledWith(new Set(['/avocado.txt']));
    });

    it('handles Backspace to shorten search and Escape to clear badge', () => {
      const onSelectionChange = vi.fn();
      const { container } = render(
        <FileList
          entries={mockEntries}
          loading={false}
          selectedPaths={new Set()}
          onSelectionChange={onSelectionChange}
          onOpen={vi.fn()}
        />
      );

      const listContainer = container.querySelector('[data-file-list="true"]')!;

      fireEvent.keyDown(listContainer, { key: 'i' });
      fireEvent.keyDown(listContainer, { key: 'm' });
      expect(screen.getByTestId('typeahead-badge')).toHaveTextContent('im');

      // Backspace removes 'm'
      fireEvent.keyDown(listContainer, { key: 'Backspace' });
      expect(screen.getByTestId('typeahead-badge')).toHaveTextContent('i');

      // Escape clears typeahead badge
      fireEvent.keyDown(listContainer, { key: 'Escape' });
      expect(screen.queryByTestId('typeahead-badge')).not.toBeInTheDocument();
    });

    it('falls back to substring matching when no prefix matches', () => {
      const onSelectionChange = vi.fn();
      const { container } = render(
        <FileList
          entries={mockEntries}
          loading={false}
          selectedPaths={new Set()}
          onSelectionChange={onSelectionChange}
          onOpen={vi.fn()}
        />
      );

      const listContainer = container.querySelector('[data-file-list="true"]')!;

      // "tar" does not start any file, but backup.tar.gz contains "tar"
      fireEvent.keyDown(listContainer, { key: 't' });
      fireEvent.keyDown(listContainer, { key: 'a' });
      fireEvent.keyDown(listContainer, { key: 'r' });

      expect(onSelectionChange).toHaveBeenLastCalledWith(new Set(['/backup.tar.gz']));
      expect(screen.getByTestId('typeahead-badge')).toHaveTextContent('tar');
    });

    it('shows "(no match)" when no file matches typed characters', () => {
      const onSelectionChange = vi.fn();
      const { container } = render(
        <FileList
          entries={mockEntries}
          loading={false}
          selectedPaths={new Set()}
          onSelectionChange={onSelectionChange}
          onOpen={vi.fn()}
        />
      );

      const listContainer = container.querySelector('[data-file-list="true"]')!;

      fireEvent.keyDown(listContainer, { key: 'z' });
      fireEvent.keyDown(listContainer, { key: 'z' });

      expect(screen.getByTestId('typeahead-badge')).toHaveTextContent('zz');
      expect(screen.getByTestId('typeahead-badge')).toHaveTextContent('no match');
    });

    it('ignores modifier keys like Ctrl and Meta', () => {
      const onSelectionChange = vi.fn();
      const { container } = render(
        <FileList
          entries={mockEntries}
          loading={false}
          selectedPaths={new Set()}
          onSelectionChange={onSelectionChange}
          onOpen={vi.fn()}
        />
      );

      const listContainer = container.querySelector('[data-file-list="true"]')!;

      // Ctrl+C should not trigger typeahead
      fireEvent.keyDown(listContainer, { key: 'c', ctrlKey: true });
      expect(screen.queryByTestId('typeahead-badge')).not.toBeInTheDocument();
    });

    it('works with Swedish characters (å, ä, ö)', () => {
      const swedishEntries: FileEntry[] = [
        { name: 'arkiv.zip', path: '/arkiv.zip', size: 10, isDirectory: false },
        { name: 'översikt.pdf', path: '/översikt.pdf', size: 20, isDirectory: false },
        { name: 'ärenden', path: '/ärenden', size: 0, isDirectory: true },
        { name: 'årsredovisning.xlsx', path: '/årsredovisning.xlsx', size: 30, isDirectory: false },
      ];

      const onSelectionChange = vi.fn();
      const { container } = render(
        <FileList
          entries={swedishEntries}
          loading={false}
          selectedPaths={new Set()}
          onSelectionChange={onSelectionChange}
          onOpen={vi.fn()}
        />
      );

      const listContainer = container.querySelector('[data-file-list="true"]')!;

      fireEvent.keyDown(listContainer, { key: 'ö' });
      expect(onSelectionChange).toHaveBeenCalledWith(new Set(['/översikt.pdf']));
      expect(screen.getByTestId('typeahead-badge')).toHaveTextContent('ö');

      fireEvent.keyDown(listContainer, { key: 'Escape' });

      fireEvent.keyDown(listContainer, { key: 'ä' });
      expect(onSelectionChange).toHaveBeenCalledWith(new Set(['/ärenden']));
      expect(screen.getByTestId('typeahead-badge')).toHaveTextContent('ä');
    });

    it('moves row focus (data-focused) to matched item and subsequent arrows continue from there', () => {
      const onSelectionChange = vi.fn();
      const { container, rerender } = render(
        <FileList
          entries={mockEntries}
          loading={false}
          selectedPaths={new Set(['/backup.tar.gz'])}
          onSelectionChange={onSelectionChange}
          onOpen={vi.fn()}
        />
      );

      const listContainer = container.querySelector('[data-file-list="true"]')!;

      // Type 'i' -> should match image.png
      fireEvent.keyDown(listContainer, { key: 'i' });
      expect(onSelectionChange).toHaveBeenCalledWith(new Set(['/image.png']));

      // Rerender with selected image.png
      rerender(
        <FileList
          entries={mockEntries}
          loading={false}
          selectedPaths={new Set(['/image.png'])}
          onSelectionChange={onSelectionChange}
          onOpen={vi.fn()}
        />
      );

      // image.png row should have data-focused="true" and ring styling
      const imageRow = container.querySelector('[data-entry-path="/image.png"]')!;
      expect(imageRow).toHaveAttribute('data-focused', 'true');
      expect(imageRow).toHaveAttribute('tabindex', '-1');
      expect(imageRow.className).toContain('ring-sky-400');

      // Now pressing ArrowDown should continue from image.png to next entry
      // In sorted mockEntries: directories first (documents), then backup.tar.gz, config.json, image.png
      // sorted order:
      // 0: documents (dir)
      // 1: backup.tar.gz
      // 2: config.json
      // 3: image.png
      // Since image.png is at index 3 (last), ArrowDown wraps around to 0 (documents)
      fireEvent.keyDown(listContainer, { key: 'ArrowDown' });
      expect(onSelectionChange).toHaveBeenLastCalledWith(new Set(['/documents']));

      // Rerender with documents
      rerender(
        <FileList
          entries={mockEntries}
          loading={false}
          selectedPaths={new Set(['/documents'])}
          onSelectionChange={onSelectionChange}
          onOpen={vi.fn()}
        />
      );

      const docRow = container.querySelector('[data-entry-path="/documents"]')!;
      expect(docRow).toHaveAttribute('data-focused', 'true');
    });
  });

  describe('Keyboard navigation shortcuts (F2, F5, Alt+ArrowUp)', () => {
    it('triggers onRenameStart when F2 is pressed on a single selected item', () => {
      const onRenameStart = vi.fn();
      const { container } = render(
        <FileList
          entries={mockEntries}
          loading={false}
          selectedPaths={new Set(['/config.json'])}
          onSelectionChange={vi.fn()}
          onOpen={vi.fn()}
          onRenameStart={onRenameStart}
        />
      );

      const listContainer = container.querySelector('[data-file-list="true"]')!;
      fireEvent.keyDown(listContainer, { key: 'F2' });
      expect(onRenameStart).toHaveBeenCalledTimes(1);
    });

    it('does not trigger onRenameStart when F2 is pressed with multiple or zero items selected', () => {
      const onRenameStart = vi.fn();
      const { container, rerender } = render(
        <FileList
          entries={mockEntries}
          loading={false}
          selectedPaths={new Set()}
          onSelectionChange={vi.fn()}
          onOpen={vi.fn()}
          onRenameStart={onRenameStart}
        />
      );

      const listContainer = container.querySelector('[data-file-list="true"]')!;
      fireEvent.keyDown(listContainer, { key: 'F2' });
      expect(onRenameStart).not.toHaveBeenCalled();

      rerender(
        <FileList
          entries={mockEntries}
          loading={false}
          selectedPaths={new Set(['/config.json', '/image.png'])}
          onSelectionChange={vi.fn()}
          onOpen={vi.fn()}
          onRenameStart={onRenameStart}
        />
      );

      fireEvent.keyDown(listContainer, { key: 'F2' });
      expect(onRenameStart).not.toHaveBeenCalled();
    });

    it('triggers onRefresh when F5 is pressed', () => {
      const onRefresh = vi.fn();
      const { container } = render(
        <FileList
          entries={mockEntries}
          loading={false}
          selectedPaths={new Set()}
          onSelectionChange={vi.fn()}
          onOpen={vi.fn()}
          onRefresh={onRefresh}
        />
      );

      const listContainer = container.querySelector('[data-file-list="true"]')!;
      fireEvent.keyDown(listContainer, { key: 'F5' });
      expect(onRefresh).toHaveBeenCalledTimes(1);
    });

    it('triggers onNavigateParent when Alt+ArrowUp is pressed', () => {
      const onNavigateParent = vi.fn();
      const { container } = render(
        <FileList
          entries={mockEntries}
          loading={false}
          selectedPaths={new Set(['/documents'])}
          onSelectionChange={vi.fn()}
          onOpen={vi.fn()}
          onNavigateParent={onNavigateParent}
        />
      );

      const listContainer = container.querySelector('[data-file-list="true"]')!;
      fireEvent.keyDown(listContainer, { key: 'ArrowUp', altKey: true });
      expect(onNavigateParent).toHaveBeenCalledTimes(1);
    });
  });

  describe('Drag & drop enhancements', () => {
    it('provides a neutral drop zone below the list that triggers onPaneDrop', () => {
      const onPaneDrop = vi.fn();
      render(
        <FileList
          entries={mockEntries}
          loading={false}
          selectedPaths={new Set()}
          onSelectionChange={vi.fn()}
          onOpen={vi.fn()}
          onPaneDrop={onPaneDrop}
        />
      );

      const dropZone = screen.getByTestId('neutral-drop-zone');
      expect(dropZone).toBeInTheDocument();

      const dropEvent = { dataTransfer: { dropEffect: 'none' } };
      fireEvent.drop(dropZone, dropEvent);
      expect(onPaneDrop).toHaveBeenCalled();
    });

    it('updates auto-scroll on dragOver near top and bottom boundaries', () => {
      const { container } = render(
        <FileList
          entries={mockEntries}
          loading={false}
          selectedPaths={new Set()}
          onSelectionChange={vi.fn()}
          onOpen={vi.fn()}
        />
      );

      const listContainer = container.querySelector('[data-file-list="true"]') as HTMLElement;
      vi.spyOn(listContainer, 'getBoundingClientRect').mockReturnValue({
        top: 100,
        bottom: 500,
        height: 400,
        left: 0,
        right: 400,
        width: 400,
        x: 0,
        y: 100,
        toJSON: () => {},
      });

      // Hover near top (< 50px from rect.top: clientY = 110)
      fireEvent.dragOver(listContainer, { clientY: 110, dataTransfer: { dropEffect: 'none' } });

      // Hover near bottom (> 400 - 50: clientY = 480)
      fireEvent.dragOver(listContainer, { clientY: 480, dataTransfer: { dropEffect: 'none' } });

      // Moving away stops auto-scroll
      fireEvent.dragLeave(listContainer);
    });

    it('spring-loads (auto-opens) a folder when hovered for 900ms during drag', () => {
      vi.useFakeTimers();
      const onOpen = vi.fn();
      render(
        <FileList
          entries={mockEntries}
          loading={false}
          selectedPaths={new Set()}
          onSelectionChange={vi.fn()}
          onOpen={onOpen}
          isDropTarget={(entry) => entry.isDirectory}
        />
      );

      const docRow = screen.getByText('documents').closest('[role="row"]')!;

      // Drag over directory
      fireEvent.dragOver(docRow, { dataTransfer: { dropEffect: 'none' } });

      // Before timer finishes, onOpen not called
      vi.advanceTimersByTime(500);
      expect(onOpen).not.toHaveBeenCalled();

      // Advance past 900ms
      vi.advanceTimersByTime(450);
      expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ name: 'documents', isDirectory: true }));

      vi.useRealTimers();
    });

    it('cancels spring-loaded timer if drag leaves directory before delay', () => {
      vi.useFakeTimers();
      const onOpen = vi.fn();
      render(
        <FileList
          entries={mockEntries}
          loading={false}
          selectedPaths={new Set()}
          onSelectionChange={vi.fn()}
          onOpen={onOpen}
          isDropTarget={(entry) => entry.isDirectory}
        />
      );

      const docRow = screen.getByText('documents').closest('[role="row"]')!;

      // Drag over directory
      fireEvent.dragOver(docRow, { dataTransfer: { dropEffect: 'none' } });
      vi.advanceTimersByTime(500);

      // Leave directory before 900ms
      fireEvent.dragLeave(docRow);

      // Advance past 900ms
      vi.advanceTimersByTime(600);
      expect(onOpen).not.toHaveBeenCalled();

      vi.useRealTimers();
    });

    it('triggers onCopySelected on Ctrl+C', () => {
      const onCopySelected = vi.fn();
      const { container } = render(
        <FileList
          entries={mockEntries}
          loading={false}
          selectedPaths={new Set(['/config.json'])}
          onSelectionChange={vi.fn()}
          onOpen={vi.fn()}
          onCopySelected={onCopySelected}
        />
      );

      const listContainer = container.querySelector('[data-file-list="true"]')!;
      fireEvent.keyDown(listContainer, { key: 'c', ctrlKey: true });
      expect(onCopySelected).toHaveBeenCalledTimes(1);
    });

    it('triggers onCutSelected on Ctrl+X', () => {
      const onCutSelected = vi.fn();
      const { container } = render(
        <FileList
          entries={mockEntries}
          loading={false}
          selectedPaths={new Set(['/config.json'])}
          onSelectionChange={vi.fn()}
          onOpen={vi.fn()}
          onCutSelected={onCutSelected}
        />
      );

      const listContainer = container.querySelector('[data-file-list="true"]')!;
      fireEvent.keyDown(listContainer, { key: 'x', ctrlKey: true });
      expect(onCutSelected).toHaveBeenCalledTimes(1);
    });

    it('triggers onPaste on Ctrl+V', () => {
      const onPaste = vi.fn();
      const { container } = render(
        <FileList
          entries={mockEntries}
          loading={false}
          selectedPaths={new Set()}
          onSelectionChange={vi.fn()}
          onOpen={vi.fn()}
          onPaste={onPaste}
        />
      );

      const listContainer = container.querySelector('[data-file-list="true"]')!;
      fireEvent.keyDown(listContainer, { key: 'v', ctrlKey: true });
      expect(onPaste).toHaveBeenCalledTimes(1);
    });

    it('stops event propagation on Ctrl+V to prevent parent pane duplicate paste', () => {
      const onPaste = vi.fn();
      const parentKeyDown = vi.fn();
      const { container } = render(
        <div onKeyDown={parentKeyDown}>
          <FileList
            entries={mockEntries}
            loading={false}
            selectedPaths={new Set()}
            onSelectionChange={vi.fn()}
            onOpen={vi.fn()}
            onPaste={onPaste}
          />
        </div>
      );

      const listContainer = container.querySelector('[data-file-list="true"]')!;
      fireEvent.keyDown(listContainer, { key: 'v', ctrlKey: true });
      expect(onPaste).toHaveBeenCalledTimes(1);
      expect(parentKeyDown).not.toHaveBeenCalled();
    });

    it('triggers onNavigateBack on Alt+Left and onNavigateForward on Alt+Right', () => {
      const onNavigateBack = vi.fn();
      const onNavigateForward = vi.fn();
      const { container } = render(
        <FileList
          entries={mockEntries}
          loading={false}
          selectedPaths={new Set()}
          onSelectionChange={vi.fn()}
          onOpen={vi.fn()}
          onNavigateBack={onNavigateBack}
          onNavigateForward={onNavigateForward}
        />
      );

      const listContainer = container.querySelector('[data-file-list="true"]')!;
      fireEvent.keyDown(listContainer, { key: 'ArrowLeft', altKey: true });
      expect(onNavigateBack).toHaveBeenCalledTimes(1);

      fireEvent.keyDown(listContainer, { key: 'ArrowRight', altKey: true });
      expect(onNavigateForward).toHaveBeenCalledTimes(1);
    });

    it('applies opacity-40 styling to cutPaths entries', () => {
      render(
        <FileList
          entries={mockEntries}
          loading={false}
          selectedPaths={new Set()}
          onSelectionChange={vi.fn()}
          onOpen={vi.fn()}
          cutPaths={new Set(['/config.json'])}
        />
      );

      const row = screen.getByText('config.json').closest('[role="row"]')!;
      expect(row.className).toContain('opacity-40');

      const uncutRow = screen.getByText('documents').closest('[role="row"]')!;
      expect(uncutRow.className).not.toContain('opacity-40');
    });
    it('clears selection on Escape when entries are selected', () => {
      const onSelectionChange = vi.fn();
      const { container } = render(
        <FileList
          entries={mockEntries}
          loading={false}
          selectedPaths={new Set(['/documents'])}
          onSelectionChange={onSelectionChange}
          onOpen={vi.fn()}
        />
      );

      const listContainer = container.querySelector('[data-file-list="true"]')!;
      fireEvent.keyDown(listContainer, { key: 'Escape' });
      expect(onSelectionChange).toHaveBeenCalledWith(new Set());
    });

    it('triggers onEntryContextMenu on ContextMenu key or Shift+F10', () => {
      const onEntryContextMenu = vi.fn();
      const { container } = render(
        <FileList
          entries={mockEntries}
          loading={false}
          selectedPaths={new Set(['/documents'])}
          onSelectionChange={vi.fn()}
          onOpen={vi.fn()}
          onEntryContextMenu={onEntryContextMenu}
        />
      );

      const listContainer = container.querySelector('[data-file-list="true"]')!;
      fireEvent.keyDown(listContainer, { key: 'ContextMenu' });
      expect(onEntryContextMenu).toHaveBeenCalledTimes(1);
      expect(onEntryContextMenu.mock.calls[0][0].path).toBe('/documents');

      fireEvent.keyDown(listContainer, { key: 'F10', shiftKey: true });
      expect(onEntryContextMenu).toHaveBeenCalledTimes(2);
    });
  });

  it('hands focus back to the list when the focused row is replaced (e.g. entering a directory)', () => {
    const props = { loading: false, selectedPaths: new Set<string>(), onSelectionChange: vi.fn(), onOpen: vi.fn() };
    const { container, rerender } = render(<FileList entries={mockEntries} {...props} />);
    const list = container.querySelector<HTMLElement>('[data-file-list="true"]')!;

    const row = container.querySelector<HTMLElement>('[data-entry-path="/documents"]')!;
    row.focus();
    expect(document.activeElement).toBe(row);

    const next: FileEntry[] = [
      { name: 'inner.txt', path: '/documents/inner.txt', size: 1, isDirectory: false, mtime: '2026-09-15 10:00' },
    ];
    rerender(<FileList entries={next} {...props} />);

    expect(document.activeElement).toBe(list);
  });

  it('leaves the selection alone for the click that follows a drag handed to the OS', () => {
    const onSelectionChange = vi.fn();
    render(
      <FileList
        entries={mockEntries}
        loading={false}
        selectedPaths={new Set(['/config.json'])}
        onSelectionChange={onSelectionChange}
        onOpen={vi.fn()}
        onDraggableStart={(_entry, e) => {
          e.preventDefault();
          return true;
        }}
      />
    );
    const row = screen.getByText('image.png').closest('[role="row"]') as HTMLElement;

    fireEvent.dragStart(row);
    fireEvent.click(row, { shiftKey: true });
    expect(onSelectionChange).not.toHaveBeenCalled();

    // the suppression is single-use, and a new mousedown clears it
    fireEvent.click(row);
    expect(onSelectionChange).toHaveBeenCalledTimes(1);
    fireEvent.dragStart(row);
    fireEvent.mouseDown(row);
    fireEvent.click(row);
    expect(onSelectionChange).toHaveBeenCalledTimes(2);
  });

  describe('resizable column widths (#214)', () => {
    it('drags a column divider to resize columns, persists per scope, and does not trigger sorting', () => {
      window.localStorage.clear();
      render(
        <FileList
          columnStorageKey="right"
          entries={mockEntries}
          loading={false}
          selectedPaths={new Set()}
          onSelectionChange={vi.fn()}
          onOpen={vi.fn()}
        />
      );

      const grid = screen.getByRole('grid', { name: 'Files' });
      expect(grid.style.getPropertyValue('--file-list-cols')).toBe('minmax(120px, 1fr) 72px 78px 128px');

      // Every direct child of the header row must be a columnheader (ARIA required-children)
      const headerRow = within(grid).getAllByRole('row')[0];
      expect(Array.from(headerRow.children).every((el) => el.getAttribute('role') === 'columnheader')).toBe(true);

      const divider = screen.getByRole('separator', { name: 'Resize Name and Size columns' });
      fireEvent.pointerDown(divider, { clientX: 300, pointerId: 1 });
      fireEvent.pointerMove(window, { clientX: 270 });
      fireEvent.pointerUp(window, { clientX: 270 });

      expect(grid.style.getPropertyValue('--file-list-cols')).toBe('minmax(120px, 1fr) 102px 78px 128px');
      expect(divider).toHaveAttribute('aria-valuenow', '102');
      // Sort order on Name did not flip from ascending to descending
      expect(screen.getAllByRole('columnheader')[0]).toHaveAttribute('aria-sort', 'ascending');
      // Saved under the pane's own localStorage key
      expect(JSON.parse(window.localStorage.getItem('fileList.columnWidths.right') || '{}')).toEqual({
        size: 102,
        perms: 78,
        modified: 128,
        v: 2,
      });
    });

    it('supports keyboard resizing, double-click reset, and leaves Ctrl+Shift+Arrow for spatial navigation', () => {
      window.localStorage.clear();
      render(
        <FileList
          columnStorageKey="left"
          entries={mockEntries}
          loading={false}
          selectedPaths={new Set()}
          onSelectionChange={vi.fn()}
          onOpen={vi.fn()}
        />
      );

      const grid = screen.getByRole('grid', { name: 'Files' });
      const divider = screen.getByRole('separator', { name: 'Resize Permissions and Modified columns' });

      // Right arrow widens Perms (+12px) and narrows Modified (-12px)
      fireEvent.keyDown(divider, { key: 'ArrowRight' });
      expect(grid.style.getPropertyValue('--file-list-cols')).toBe('minmax(120px, 1fr) 72px 90px 116px');

      // Ctrl+Shift+ArrowLeft is ignored by the divider so global spatial navigation keeps working
      fireEvent.keyDown(divider, { key: 'ArrowLeft', ctrlKey: true, shiftKey: true });
      expect(grid.style.getPropertyValue('--file-list-cols')).toBe('minmax(120px, 1fr) 72px 90px 116px');

      // Double-click resets back to defaults
      fireEvent.doubleClick(divider);
      expect(grid.style.getPropertyValue('--file-list-cols')).toBe('minmax(120px, 1fr) 72px 78px 128px');
    });

    it('restores saved column widths independently per pane scope on mount', () => {
      window.localStorage.clear();
      window.localStorage.setItem('fileList.columnWidths.left', JSON.stringify({ size: 88, perms: 96, modified: 140, v: 2 }));

      const { unmount } = render(
        <FileList
          columnStorageKey="left"
          entries={mockEntries}
          loading={false}
          selectedPaths={new Set()}
          onSelectionChange={vi.fn()}
          onOpen={vi.fn()}
        />
      );
      expect(screen.getByRole('grid', { name: 'Files' }).style.getPropertyValue('--file-list-cols')).toBe(
        'minmax(120px, 1fr) 88px 96px 140px'
      );
      unmount();

      render(
        <FileList
          columnStorageKey="right"
          entries={mockEntries}
          loading={false}
          selectedPaths={new Set()}
          onSelectionChange={vi.fn()}
          onOpen={vi.fn()}
        />
      );
      expect(screen.getByRole('grid', { name: 'Files' }).style.getPropertyValue('--file-list-cols')).toBe(
        'minmax(120px, 1fr) 72px 78px 128px'
      );
    });
  });

  describe('Multi-select keyboard and Shift+Click selection (#221)', () => {
    const ControlledFileList = ({
      entries = mockEntries,
      initialSelected = [] as string[],
      focusRequest = null as { path: string; id: number } | null,
    }) => {
      const [selected, setSelected] = useState<Set<string>>(() => new Set(initialSelected));
      return (
        <FileList
          entries={entries}
          loading={false}
          selectedPaths={selected}
          onSelectionChange={setSelected}
          focusRequest={focusRequest}
          onOpen={vi.fn()}
        />
      );
    };

    const getSelectedPaths = () =>
      screen
        .getAllByRole('row', { selected: true })
        .map((row) => row.getAttribute('data-entry-path'));

    // Default sorted order of mockEntries (dirs first, then files alphabetically):
    // 0: /documents, 1: /backup.tar.gz, 2: /config.json, 3: /image.png

    it('extends and shrinks consecutive selection with Shift+ArrowDown/ArrowUp and clamps at list ends', () => {
      const { container } = render(<ControlledFileList />);
      const list = container.querySelector('[data-file-list="true"]') as HTMLElement;

      // Focus first row (/documents)
      fireEvent.keyDown(list, { key: 'ArrowDown' });
      expect(getSelectedPaths()).toEqual(['/documents']);

      // Shift+ArrowDown twice -> selects 3 consecutive rows
      fireEvent.keyDown(list, { key: 'ArrowDown', shiftKey: true });
      fireEvent.keyDown(list, { key: 'ArrowDown', shiftKey: true });
      expect(getSelectedPaths()).toEqual(['/documents', '/backup.tar.gz', '/config.json']);

      // Shift+ArrowUp -> shrinks back to 2 rows
      fireEvent.keyDown(list, { key: 'ArrowUp', shiftKey: true });
      expect(getSelectedPaths()).toEqual(['/documents', '/backup.tar.gz']);

      // Shift+ArrowDown to end and one extra step -> clamps at last row (no wrap)
      fireEvent.keyDown(list, { key: 'ArrowDown', shiftKey: true });
      fireEvent.keyDown(list, { key: 'ArrowDown', shiftKey: true });
      fireEvent.keyDown(list, { key: 'ArrowDown', shiftKey: true });
      expect(getSelectedPaths()).toEqual(['/documents', '/backup.tar.gz', '/config.json', '/image.png']);
      expect(container.querySelector('[data-focused="true"]')).toHaveAttribute('data-entry-path', '/image.png');
    });

    it('selects single boundary row when Shift+Arrow is pressed with no active focus', () => {
      const { container } = render(<ControlledFileList />);
      const list = container.querySelector('[data-file-list="true"]') as HTMLElement;

      fireEvent.keyDown(list, { key: 'ArrowDown', shiftKey: true });
      expect(getSelectedPaths()).toEqual(['/documents']);
    });

    it('selects range to first or last row with Shift+Home and Shift+End', () => {
      const { container } = render(<ControlledFileList />);
      const list = container.querySelector('[data-file-list="true"]') as HTMLElement;

      // Click /backup.tar.gz (index 1)
      fireEvent.click(screen.getByText('backup.tar.gz').closest('[role="row"]')!);
      expect(getSelectedPaths()).toEqual(['/backup.tar.gz']);

      fireEvent.keyDown(list, { key: 'End', shiftKey: true });
      expect(getSelectedPaths()).toEqual(['/backup.tar.gz', '/config.json', '/image.png']);

      fireEvent.keyDown(list, { key: 'Home', shiftKey: true });
      expect(getSelectedPaths()).toEqual(['/documents', '/backup.tar.gz']);
    });

    it('moves focus without changing selection on Ctrl+Arrow and toggles non-contiguous rows with Space', () => {
      const { container } = render(<ControlledFileList />);
      const list = container.querySelector('[data-file-list="true"]') as HTMLElement;

      // Select row 0 (/documents)
      fireEvent.keyDown(list, { key: 'ArrowDown' });
      expect(getSelectedPaths()).toEqual(['/documents']);

      // Move focus down twice with Ctrl+ArrowDown -> selection unchanged, focused row is unselected
      fireEvent.keyDown(list, { key: 'ArrowDown', ctrlKey: true });
      fireEvent.keyDown(list, { key: 'ArrowDown', ctrlKey: true });
      expect(getSelectedPaths()).toEqual(['/documents']);

      const focusedRow = container.querySelector('[data-focused="true"]') as HTMLElement;
      expect(focusedRow).toHaveAttribute('data-entry-path', '/config.json');
      expect(focusedRow).toHaveAttribute('aria-selected', 'false');
      expect(focusedRow.className).not.toContain('bg-sky-500/25');

      // Space toggles focused row into selection without losing /documents, and prevents scroll
      const notPrevented = fireEvent.keyDown(list, { key: ' ' });
      expect(notPrevented).toBe(false);
      expect(getSelectedPaths()).toEqual(['/documents', '/config.json']);

      // Space again toggles /config.json back off
      fireEvent.keyDown(list, { key: ' ' });
      expect(getSelectedPaths()).toEqual(['/documents']);
    });

    it('toggles a single selected focused row off and back on with Space', () => {
      const { container } = render(<ControlledFileList />);
      const list = container.querySelector('[data-file-list="true"]') as HTMLElement;

      fireEvent.keyDown(list, { key: 'ArrowDown' });
      expect(getSelectedPaths()).toEqual(['/documents']);

      fireEvent.keyDown(list, { key: ' ' });
      expect(screen.queryAllByRole('row', { selected: true })).toHaveLength(0);
      expect(container.querySelector('[data-focused="true"]')).toHaveAttribute('data-entry-path', '/documents');

      fireEvent.keyDown(list, { key: ' ' });
      expect(getSelectedPaths()).toEqual(['/documents']);
    });

    it('ignores Ctrl+Shift+Arrow so global spatial navigation keeps ownership', () => {
      const { container } = render(<ControlledFileList />);
      const list = container.querySelector('[data-file-list="true"]') as HTMLElement;

      fireEvent.keyDown(list, { key: 'ArrowDown' });
      expect(getSelectedPaths()).toEqual(['/documents']);

      fireEvent.keyDown(list, { key: 'ArrowDown', ctrlKey: true, shiftKey: true });
      expect(getSelectedPaths()).toEqual(['/documents']);
      expect(container.querySelector('[data-focused="true"]')).toHaveAttribute('data-entry-path', '/documents');
    });

    it('shrinks Shift+Click range when clicking closer to anchor and preserves anchor by path after re-sorting', () => {
      render(<ControlledFileList />);

      // Click /backup.tar.gz (index 1), Shift+Click /image.png (index 3) -> [1..3]
      fireEvent.click(screen.getByText('backup.tar.gz').closest('[role="row"]')!);
      fireEvent.click(screen.getByText('image.png').closest('[role="row"]')!, { shiftKey: true });
      expect(getSelectedPaths()).toEqual(['/backup.tar.gz', '/config.json', '/image.png']);

      // Shift+Click /config.json (index 2) -> shrinks to [1..2]
      fireEvent.click(screen.getByText('config.json').closest('[role="row"]')!, { shiftKey: true });
      expect(getSelectedPaths()).toEqual(['/backup.tar.gz', '/config.json']);

      // Flip Name sort to descending: order becomes /documents (0), /image.png (1), /config.json (2), /backup.tar.gz (3)
      // Anchor is still /backup.tar.gz (now at index 3!), NOT stale index 1 (/image.png)
      fireEvent.click(screen.getByRole('button', { name: 'Name' }));
      fireEvent.click(screen.getByText('config.json').closest('[role="row"]')!, { shiftKey: true });
      expect(getSelectedPaths()).toEqual(['/config.json', '/backup.tar.gz']);
    });

    it('handles Shift+Space as toggle without starting typeahead', () => {
      const { container } = render(<ControlledFileList />);
      const list = container.querySelector('[data-file-list="true"]') as HTMLElement;

      fireEvent.keyDown(list, { key: 'ArrowDown' });
      expect(getSelectedPaths()).toEqual(['/documents']);

      fireEvent.keyDown(list, { key: ' ', shiftKey: true });
      expect(screen.queryByTestId('typeahead-badge')).not.toBeInTheDocument();
      expect(screen.queryAllByRole('row', { selected: true })).toHaveLength(0);
    });

    it('leaves external multi-selection untouched when Space is pressed with no visible focus', () => {
      const { container } = render(
        <ControlledFileList initialSelected={['/documents', '/backup.tar.gz']} />
      );
      const list = container.querySelector('[data-file-list="true"]') as HTMLElement;

      expect(container.querySelector('[data-focused="true"]')).toBeNull();
      fireEvent.keyDown(list, { key: ' ' });
      expect(getSelectedPaths()).toEqual(['/documents', '/backup.tar.gz']);
    });

    it('supports PageDown/PageUp (with Shift), Insert toggle-and-advance, Caps Lock Ctrl+A, and macOS Cmd+Down/Up/Backspace', () => {
      const onOpen = vi.fn();
      const onNavigateParent = vi.fn();
      const onDeleteSelected = vi.fn();

      const MacHarness = () => {
        const [selected, setSelected] = useState<Set<string>>(new Set());
        return (
          <FileList
            entries={mockEntries}
            loading={false}
            selectedPaths={selected}
            onSelectionChange={setSelected}
            onOpen={onOpen}
            onNavigateParent={onNavigateParent}
            onDeleteSelected={onDeleteSelected}
            isMac={true}
          />
        );
      };

      const { container } = render(<MacHarness />);
      const list = container.querySelector('[data-file-list="true"]') as HTMLElement;

      // Insert toggles row 0 (/documents) and advances focus to row 1 (/backup.tar.gz)
      fireEvent.keyDown(list, { key: 'Insert' });
      expect(getSelectedPaths()).toEqual(['/documents']);
      expect(container.querySelector('[data-focused="true"]')).toHaveAttribute('data-entry-path', '/backup.tar.gz');

      // Shift+PageDown extends range from anchor (/documents)
      fireEvent.keyDown(list, { key: 'PageDown', shiftKey: true });
      expect(getSelectedPaths()).toEqual(['/documents', '/backup.tar.gz', '/config.json']);

      // Cmd+Down opens focused entry (/config.json), Cmd+Up goes to parent, Cmd+Backspace deletes selection
      fireEvent.keyDown(list, { key: 'ArrowDown', metaKey: true });
      expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ path: '/config.json' }));

      fireEvent.keyDown(list, { key: 'ArrowUp', metaKey: true });
      expect(onNavigateParent).toHaveBeenCalledTimes(1);

      fireEvent.keyDown(list, { key: 'Backspace', metaKey: true });
      expect(onDeleteSelected).toHaveBeenCalledTimes(1);

      // Caps Lock Cmd+A selects all
      fireEvent.keyDown(list, { key: 'A', code: 'KeyA', metaKey: true });
      expect(getSelectedPaths()).toHaveLength(4);
    });

    it('still triggers delete on Shift+Delete when entries are selected', () => {
      const onDeleteSelected = vi.fn();
      const { container } = render(
        <FileList
          entries={mockEntries}
          loading={false}
          selectedPaths={new Set(['/backup.tar.gz'])}
          onSelectionChange={vi.fn()}
          onOpen={vi.fn()}
          onDeleteSelected={onDeleteSelected}
          isMac={false}
        />
      );
      const list = container.querySelector('[data-file-list="true"]') as HTMLElement;

      fireEvent.keyDown(list, { key: 'Delete', shiftKey: true });
      expect(onDeleteSelected).toHaveBeenCalledTimes(1);
    });

    it('starts Insert at row 0 rather than toggling the first selected row when no row has focus', () => {
      const { container } = render(
        <ControlledFileList initialSelected={['/backup.tar.gz', '/config.json']} />
      );
      const list = container.querySelector('[data-file-list="true"]') as HTMLElement;

      expect(container.querySelector('[data-focused="true"]')).toBeNull();
      fireEvent.keyDown(list, { key: 'Insert' });

      // Row 0 (/documents) is toggled on; pre-selected /backup.tar.gz stays selected; focus moves to row 1
      expect(getSelectedPaths()).toEqual(['/documents', '/backup.tar.gz', '/config.json']);
      expect(container.querySelector('[data-focused="true"]')).toHaveAttribute('data-entry-path', '/backup.tar.gz');
    });

    it('does not steal focus from column sort buttons or inline rename inputs when sorted rows update, while honoring focusRequest', async () => {
      const { rerender } = render(
        <FileList
          entries={mockEntries}
          loading={false}
          selectedPaths={new Set(['/config.json'])}
          onSelectionChange={vi.fn()}
          onOpen={vi.fn()}
        />
      );

      const sizeHeaderBtn = screen.getByRole('button', { name: 'Size' });
      sizeHeaderBtn.focus();
      fireEvent.click(sizeHeaderBtn);
      expect(document.activeElement).toBe(sizeHeaderBtn);
      await new Promise((r) => setTimeout(r, 60));
      expect(document.activeElement).toBe(sizeHeaderBtn);

      // Explicit focusRequest still moves focus into the list even when focus was outside
      rerender(
        <FileList
          entries={mockEntries}
          loading={false}
          selectedPaths={new Set(['/documents'])}
          focusRequest={{ path: '/documents', id: 1 }}
          onSelectionChange={vi.fn()}
          onOpen={vi.fn()}
        />
      );
      expect(document.activeElement).toHaveAttribute('data-entry-path', '/documents');
    });

    it('keeps focus on an externally selected single row after toggling it off with Space', () => {
      const { container } = render(
        <ControlledFileList initialSelected={['/backup.tar.gz']} />
      );
      const list = container.querySelector('[data-file-list="true"]') as HTMLElement;

      // Externally selected single row shows focus ring via activePath fallback
      expect(container.querySelector('[data-focused="true"]')).toHaveAttribute('data-entry-path', '/backup.tar.gz');

      // First Space deselects it but must preserve focus on that row
      fireEvent.keyDown(list, { key: ' ' });
      expect(screen.queryAllByRole('row', { selected: true })).toHaveLength(0);
      expect(container.querySelector('[data-focused="true"]')).toHaveAttribute('data-entry-path', '/backup.tar.gz');

      // Second Space re-selects the same row
      fireEvent.keyDown(list, { key: ' ' });
      expect(getSelectedPaths()).toEqual(['/backup.tar.gz']);
    });

    it('does not preventDefault on Ctrl+Shift+Home/End/PageUp/PageDown', () => {
      const { container } = render(<ControlledFileList initialSelected={['/backup.tar.gz']} />);
      const list = container.querySelector('[data-file-list="true"]') as HTMLElement;

      for (const key of ['Home', 'End', 'PageUp', 'PageDown']) {
        const notPrevented = fireEvent.keyDown(list, { key, ctrlKey: true, shiftKey: true });
        expect(notPrevented).toBe(true);
      }
    });

    it('exposes symlink and special-file types to screen readers via sr-only text', () => {
      render(
        <FileList
          entries={[
            { name: 'resolv.conf', path: '/etc/resolv.conf', size: 926, isDirectory: false, isSymlink: true, permissions: '644' },
            { name: 'docker.sock', path: '/var/run/docker.sock', size: 0, isDirectory: false, isSpecial: true, permissions: '660' },
            { name: 'plain.txt', path: '/etc/plain.txt', size: 10, isDirectory: false, permissions: '644' },
          ]}
          loading={false}
          selectedPaths={new Set()}
          onSelectionChange={vi.fn()}
          onOpen={vi.fn()}
        />
      );

      const linkCell = within(screen.getByText('resolv.conf').closest('[role="row"]') as HTMLElement).getAllByRole('gridcell')[0];
      expect(linkCell.querySelector('.sr-only')).toHaveTextContent('Symbolic link');

      const specialCell = within(screen.getByText('docker.sock').closest('[role="row"]') as HTMLElement).getAllByRole('gridcell')[0];
      expect(specialCell.querySelector('.sr-only')).toHaveTextContent('Special file (socket, pipe, or device)');

      const plainCell = within(screen.getByText('plain.txt').closest('[role="row"]') as HTMLElement).getAllByRole('gridcell')[0];
      expect(plainCell.querySelector('.sr-only')).toBeNull();
    });
  });
});
