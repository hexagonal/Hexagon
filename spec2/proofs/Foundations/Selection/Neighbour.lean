import Foundations.Selection.Boundary
namespace Neighbour
open Visible Shape Authority Authority.Fields Cuts Eligibility Policy Policy.Expr

-- {read = p => p.name, limit = settings.limit}
-- Nobody extracts 'read'. The selection is only its neighbour.
def record := pair lam (select ref)
-- {read = p => p.name, limit = 10}
def plain := pair lam literal

theorem status : finished false record = false ∧ finished true record = true ∧
    finished false plain = true ∧ finished true plain = true := by decide

-- Treating all selections as computed lets a later nominal call decide the inner '.name'
-- only because of the neighbour. The finished selection rule treats both records alike.
theorem nominalCall (n : Nat) :
    Read.acceptedFor (atBinding false record (Read.readCut false)) [hole 0] [] [.nominal n] ∧
    ¬ Read.acceptedFor (atBinding false plain (Read.readCut false)) [hole 0] [] [.nominal n] ∧
    ¬ Read.acceptedFor (atBinding true record (Read.readCut false)) [hole 0] [] [.nominal n] ∧
    ¬ Read.acceptedFor (atBinding true plain (Read.readCut false)) [hole 0] [] [.nominal n] :=
  ⟨(Read.three n).2.1,(Read.three n).2.2,(Read.three n).2.2,(Read.three n).2.2⟩

theorem arity :
    (atBinding false record (Mark.cut false)).waits [hole 0] ∧
    ¬ (atBinding false plain (Mark.cut false)).waits [hole 0] ∧
    ¬ (atBinding true record (Mark.cut false)).waits [hole 0] :=
  ⟨Mark.share,Mark.independent,Mark.independent⟩
end Neighbour
