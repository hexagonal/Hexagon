/- Comparing complete products: why evidence for a part is not enough. -/
namespace Order

-- 1. For `Ord` the problem needs no fault. Two ordinary, finished comparisons
-- of the old record do not say where the first difference was.
def compare : List Ordering → Ordering
  | [] => .eq
  | .eq :: rest => compare rest
  | x :: _ => x
theorem cannotFuse : ¬ ∃ combine : Ordering → Ordering → Ordering, ∀ before after added,
    combine (compare [before,after]) added = compare [before,added,after] := by
  rintro ⟨combine,h⟩
  have l : combine .lt .gt = .lt := h .lt .eq .gt
  have r : combine .lt .gt = .gt := h .eq .lt .gt
  exact absurd (l.symm.trans r) (by decide)

-- 2. Two traversal orders for one type. Field `code` faults, `zone` differs.
inductive Result | same | less | greater | fault deriving DecidableEq
def scan : List Result → Result
  | [] => .same
  | .same :: rest => scan rest
  | x :: _ => x
def zone := Result.less
def code := Result.fault
theorem byDeclaration : scan [zone,code] = .less := rfl
theorem byName : scan [code,zone] = .fault := rfl

-- 3. `None == None` gives the same answer for every element type and every `Eq`.
theorem anyElement {α : Type} (eq : BEq α) : ((none : Option α) == none) = true := rfl
end Order
