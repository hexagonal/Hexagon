import Foundations.Selection.Delayed
namespace SelectBoundary
open Visible Shape Authority Authority.Append Authority.Fields AppendModel AppendModel.Net
open Eligibility Cuts Policy Policy.Expr

-- A selected lambda in a literal. The selection and the lambda share one
-- binding boundary. The function body itself has no extra local let here.
def projection := select (pair lam literal)

theorem newlyFinished : finished false projection = false ∧
    finished true projection = true := by decide

theorem arityChange :
    (atBinding false projection (Mark.cut false)).waits [hole 0] ∧
    ¬ (atBinding true projection (Mark.cut false)).waits [hole 0] ∧
    ¬ admitted [] [Mark.mark (hole 1)] ∧
    solved Mark.arg Mark.demo = true := by
  refine ⟨Mark.share,Mark.independent,Mark.missing,?_⟩
  apply (Mark.exactCalls (hole 0) [⟨Mark.flag,hole 1⟩,⟨Mark.flag,hole 2⟩] [Mark.name] []).mpr
  exact ⟨fun i => if i = 0 then pack [Mark.name] else pack [Mark.name,Mark.flag],
    rfl,rfl,rfl,trivial⟩

theorem fieldChange (n : Nat) :
    Read.acceptedFor (atBinding false projection (Read.readCut false)) [hole 0] [] [.nominal n] ∧
    ¬ Read.acceptedFor (atBinding true projection (Read.readCut false)) [hole 0] [] [.nominal n] ∧
    Read.acceptedFor (atBinding true projection (Read.readCut false)) [hole 0] [.nominal n] [] :=
  ⟨(Read.three n).2.1,(Read.three n).2.2,(Read.three n).1⟩

-- Any chain of projections and wrappers must behave like the underlying
-- finished expression at a cut with the same solved result and obligations.
inductive Chain
 | stop
 | picked (next : Chain)
 | annotated (next : Chain)

def applyPath : Chain → Expr → Expr
 | .stop, x => x
 | .picked p, x => select (applyPath p x)
 | .annotated p, x => wrap (applyPath p x)

theorem chain (p : Chain) (e : Expr) : finished true (applyPath p e) = finished true e := by
  induction p <;> simp_all [applyPath,finished]

theorem noEscape (p : Chain) (c : Cut) :
    atBinding true (applyPath p compute) c = {c with computed := true} := by
  simp [atBinding,chain,finished]

theorem noDelay (p : Chain) (c : Cut) :
    atBinding true (applyPath p projection) c = atBinding true lam c := by
  simp [atBinding,chain,newlyFinished.2,finished]

-- A field has only one type on any fixed receiver, for any lookup table.
-- No direction from a known field type back to its receiver is needed.
theorem captured (lookup : Shape → String → Option Shape) (key : String)
    (a : reads lookup key 0 1 s) (b : reads lookup key 0 1 u)
    (fixed : s 0 = u 0) : s 1 = u 1 := by
  exact Option.some.inj (a.symm.trans ((congrArg (fun t => lookup t key) fixed).trans b))

theorem capturedChain (get : Shape → String → Option Shape) (keys : List String)
    (t u x y : Shape) (h : t = u)
    (a : keys.foldlM get t = some x) (b : keys.foldlM get u = some y) :
    x = y := by
  subst u
  exact Option.some.inj (a.symm.trans b)

-- At a finished projection, a captured receiver still determines its field.
theorem waiting : (atBinding true projection (Read.readCut false [hole 0])).waits
    [hole 0,hole 1] := by
  have h := ExportCheck.closure (support [hole 0] ++ []) [([0],1)]
  have mem := h.1 (show 0 ∈ support [hole 0] ++ [] by decide)
  have m := h.2.1 ([0],1) (by simp) (by simpa using mem)
  intro i hi
  simp [support,fv] at hi
  rcases hi with rfl|rfl
  · exact mem
  · exact m
end SelectBoundary
