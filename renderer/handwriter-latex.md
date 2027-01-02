# Handwriter — supported LaTeX

What `renderer/handwriter.js` understands. Anything not listed here is **left off the page**, and
the status bar shows `⚠ Not supported, left out: …` naming each command or environment. Its name
and `[options]` are never written out as text; text in its braced arguments is kept.

Regression tests: `node --test tests/handwriter-layout.test.js` (layout positions, stub font).

## Display math: where blocks go

| Toolbar / source | A display block starts… |
|---|---|
| **Left** (default) | flush left at the insertion point: the text's left edge, or the list's indent inside a list. No extra indent unless the source sets `\setlength{\mathindent}{…}` |
| **Centered** (only when chosen) | centred, **as one block** (its rows keep one left edge) |
| `\begin{fleqn}[len] … \end{fleqn}` (nccmath) | flush left at `len` from the text edge, whatever the toolbar says. No option = flush at the text edge |
| `\documentclass[fleqn]{…}` / `\usepackage[fleqn]{amsmath}` | every display flush left at `\mathindent` (2.5 em by default) |
| `flalign`, `\intertext{…}` | from the text's left margin |

Rows of one block always share their left edge and their sideways "messiness" wander, so `&`
columns stay lined up at any Mess setting.

**Row spacing:** every row of a display is its own line of the page, set one ruled row apart
(plain paper: 1.3 × text size). A pair of rows only moves further apart when their ink would
actually meet, such as a tall `\frac`. `\displaystyle` alone doesn't add space. `\\[len]` adds
`len`. On ruled/grid/dot paper, rows always land on a line. A display that is only one
`aligned`/`split`/`gathered`/`array`/`align*`… is written as its rows, the same as `align*` itself.
A ruled `array` (with `|` or `\hline`) stays one drawn table.

**Long rows** carry on onto the next line (breaking before a top-level `+`, `−`, relation or
`\quad`), indented under the row. Only a piece with nowhere to break is shrunk.

## Environments

| Environment | Layout |
|---|---|
| `align`, `align*`, `aligned`, `split` | columns alternate **right \| left** about each `&`; column pairs 1.5 em apart |
| `alignat`, `alignat*`, `alignedat` | same, with no space between pairs |
| `flalign`, `flalign*` | same; first pair flush left, last pair flush right |
| `eqnarray`, `eqnarray*` | `r c l` |
| `gather`, `gather*`, `equation`, `equation*`, `displaymath`, `\[ … \]`, `$$ … $$` | each row on its own (centred in Centered mode) |
| `gathered` | rows centred on each other, as one block |
| `multline`, `multline*` | first row left, last row right, middle rows centred |
| `array{spec}` | `l c r`, `p{…}`/`m{…}`/`b{…}`/`X` (as `l`), `\|` rules, `*{n}{…}`, `>{…}`/`<{…}` (ignored), `@{}`; `\hline`, `\toprule`/`\midrule`/`\bottomrule`; `[t]`/`[b]` accepted |
| `matrix`, `pmatrix`, `bmatrix`, `Bmatrix`, `vmatrix`, `Vmatrix`, `smallmatrix`, `*matrix*[l\|c\|r]` | centred cells; `*` forms take a column alignment |
| `cases`, `dcases`, `rcases` | left-aligned value/condition |
| `\substack{…}`, `subarray` | small stacked rows |
| `fleqn` (nccmath) | see above |
| `math` | inline math, like `$…$` |
| `itemize`, `enumerate`, `description` | lists (nested to 3 levels). `[options]` ignored with a warning |
| `center`, `flushleft`, `flushright` | text alignment; `\centering`, `\raggedleft`, `\raggedright` inside an environment |
| `verbatim`, `lstlisting` | words line by line |
| `abstract` | "Abstract" heading |
| `quote`, `quotation`, `verse`, `figure`, `table`, `minipage`, `theorem`, `proof`, `lemma`, `definition`, `example` | paragraph break around the contents |
| `tabular`, `array` outside math | cells written as running text (warning) |
| `tikzpicture`, `comment`, `filecontents` | left out (warning) |

Equation numbers (`equation`, `align`… without `*`) and `\tag{…}` aren't written (warning).
`\label`, `\nonumber`, `\notag` are accepted silently.

## Horizontal and vertical space

| Command | Width |
|---|---|
| `\hspace{len}`, `\hspace*{len}` | `len`, in math and text, anywhere in a row, including at its start (text: dropped right after an automatic line wrap, like TeX, unless `\hspace*`) |
| `\quad`, `\qquad`, `\enspace`, `\enskip` | 1, 2, ½, ½ em |
| `\,` `\:` `\>` `\;` `\!` `\ ` `~` | 3/18, 4/18, 4/18, 5/18 em; `\!` −3/18 em (math only); a word space; a word space |
| `\thinspace`, `\medspace`, `\thickspace`, `\negthinspace`… | as in amsmath |
| `\hskip`, `\kern`, `\mkern`, `\mskip`, `\mspace{…}` | the given dimension (glue `plus`/`minus` parts dropped) |
| `\phantom`, `\hphantom`, `\vphantom` | the box's space without ink |
| `\indent` | `\parindent` (1.5 em) |
| `\hfill`, `\hfil`, `\dotfill` | written as a fixed gap (warning) |
| `\vspace{len}` | `len` |
| `\bigskip`, `\medskip`, `\smallskip` | 1, ½, ½ ruled row |
| `\\`, `\\[len]`, `\\*`, `\newline` | line break (+ `len`) |

**Lengths:** `em ex pt bp pc dd cc mm cm in sp mu`, with physical units taken at LaTeX's 10 pt text
(10 pt = 1 em at any Size). Registers: `\parindent` (1.5 em), `\mathindent` (2.5 em), `\quad`,
`\qquad`, `\arraycolsep`, `\tabcolsep`, `\textwidth`/`\linewidth`/`\columnwidth`, with an optional
factor in front (`0.5\parindent`). `\setlength{\mathindent}{…}` is honoured. Other `\setlength`
registers are ignored (with a warning, except `\parindent`/`\parskip`: paragraphs here are never
indented).

## Text mode

Preamble skipped (`\documentclass`, `\usepackage`…); `\newcommand`, `\renewcommand`,
`\providecommand`, `\def`, `\DeclareMathOperator` (with arguments and an optional default) are
expanded. `\title`/`\author`/`\date` + `\maketitle`, `\section`… `\paragraph` (numbered, `*`),
`\item[label]`, `\textbf`, `\textit`, `\emph`, `\textsl`, `\underline`, `\textrm`/`\textsf`/
`\texttt`/`\textup`/`\textnormal`/`\textsc`/`\mbox`/`\makebox`/`\fbox`, `\textcolor`, `\color`,
`\bf`/`\it`/`\rm`…, size commands `\tiny` … `\Huge`, `\par`, `\newpage`/`\clearpage`, `\today`,
`\footnote` (in parentheses), `\url`, `\href`, `\ref`/`\eqref` (as `?`), `\cite` (as `[?]`), common
text symbols (`\textdegree`, `\S`, `\ldots`, …), `--`/`---`, quotes. `\includegraphics` is left out
(warning).

## Math mode

Greek letters; `\frac`, `\dfrac`, `\tfrac`, `\cfrac`, `\binom` family; `\sqrt[n]{…}`; `^` `_` `'`;
big operators `\sum \prod \coprod \bigcup \bigcap \bigoplus \bigotimes \bigvee \bigwedge \int \iint
\iiint \oint` with `\limits`/`\nolimits`; operator names (`\sin`, `\lim`, `\max`, …,
`\operatorname`, `\operatorname*`); `\left … \middle … \right`, `\big`…`\Bigg` (`l`/`r`/`m`);
accents `\vec \hat \widehat \bar \overline \dot \ddot \tilde \widetilde \underline \check \breve
\acute \grave \overrightarrow \overleftarrow \overbrace \underbrace`; `\overset`, `\underset`,
`\stackrel`, `\xrightarrow`, `\xleftarrow`; arrows (`\to`, `\Rightarrow`, `\implies`, `\iff`,
`\mapsto`, long forms…); relations/binary operators/delimiters (`\leq \geq \neq \approx \equiv \sim
\propto \in \subset \cdot \times \pm \langle \lfloor`, …); `\cdots \ldots \vdots \ddots`; `\boxed`,
`\cancel`/`\bcancel`/`\xcancel`; `\mathbf`, `\boldsymbol`, `\bm`, `\mathbb`, `\mathrm`, `\mathcal`
(and other `\math…` fonts, written in the hand); `\text`, `\textbf`, `\textit`; `\color`,
`\textcolor`; `\displaystyle`, `\textstyle`, `\scriptstyle`; `\not=`, `\not\in`; `\pmod`, `\bmod`;
`\intertext`, `\shortintertext`.

## Known gaps

- Equation numbers / `\tag` aren't written.
- Paragraphs are never first-line indented (`\parindent` only matters as a length).
- `\cline` (partial table rules), `@{…}`/`!{…}` column contents, `S`/`D` column types: approximated, with a warning.
- `\hfill` is a fixed gap, not stretchy.
- Text tables (`tabular`) aren't laid out as tables.
- `\not` before anything other than `=` / `\in`.
